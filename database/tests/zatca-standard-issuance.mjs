import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openZatcaIssuanceFixture } from './zatca-issuance-fixture.mjs';

const dir = new URL('../../.tmp/zatca-issuance/', import.meta.url);
const seed = await openZatcaIssuanceFixture();
const { db, actor, peer, other, issue, one, draft, completeBuyer, changeBuyer } = seed;

async function race(first, second) {
  let unlock, locked;
  const held = new Promise(resolve => { locked = resolve; });
  const release = new Promise(resolve => { unlock = resolve; });
  const a = issue(actor,first,{beforeCommit:async () => { locked(); await release; }});
  await Promise.race([held,a]);
  const b = issue(peer,second);
  let blocked;
  try {
    for (let attempt=0; attempt<80 && !blocked; attempt++) {
      blocked = await one(`SELECT waiting.pid AS waiter, active.pid AS holder
        FROM pg_stat_activity waiting JOIN pg_stat_activity active ON active.pid=ANY(pg_blocking_pids(waiting.pid))
        WHERE waiting.datname=current_database() AND waiting.query LIKE 'SELECT * FROM % FOR UPDATE' LIMIT 1`);
      if (!blocked) await new Promise(resolve => setTimeout(resolve,50));
    }
  } finally { unlock(); }
  const results = await Promise.all([a,b]);
  assert.ok(blocked);
  assert.notEqual(blocked.waiter,blocked.holder);
  return { results, blocked };
}

try {
  const first = await draft();
  const state = id => one(`SELECT invoice_number,status,
    (SELECT count(*)::int FROM journal_entries WHERE entry_number='INV-'||$1::text) AS journals,
    (SELECT count(*)::int FROM zatca_prepared_standard_documents WHERE invoice_id=$1::uuid) AS documents,
    (SELECT last_icv::int FROM zatca_preparation_units WHERE company_id=$2) AS icv
    FROM invoices WHERE id=$1::uuid`,[id,actor.company]);
  const baseline = await state(first);
  assert.match(baseline.invoice_number,/^DRAFT-/);
  await assert.rejects(issue(actor,first), error => error.fields?.includes('buyer.streetName'));
  assert.deepEqual(await state(first),baseline);
  await completeBuyer();
  await assert.rejects(issue(actor,first,{beforeCommit:()=>{ throw Error('injected rollback'); }}),/injected rollback/);
  assert.deepEqual(await state(first),baseline);
  await assert.rejects(issue(other,first),{code:'42501'});
  const same = await race(first,first);
  const [saved,retried] = same.results;
  assert.equal(saved.uuid,retried.uuid);
  assert.equal(saved.xml,retried.xml);
  assert.equal(retried.replayed,true);
  assert.deepEqual(await state(first),{invoice_number:saved.final_number,status:'issued',journals:1,documents:1,icv:1});
  await changeBuyer('Changed after issue & "Buyer"\rQA');
  assert.equal((await issue(actor,first)).xml,saved.xml);
  assert.equal((await issue(actor,first)).snapshot.buyer.legalName,saved.snapshot.buyer.legalName);
  const second = await draft(), third = await draft();
  const different = await race(second,third);
  const [next,last] = different.results;
  assert.deepEqual([saved.icv,next.icv,last.icv].map(Number),[1,2,3]);
  assert.equal(next.pih,saved.invoice_hash);
  assert.equal(last.pih,next.invoice_hash);
  for (const id of [second,third]) {
    const record = await state(id);
    assert.equal(record.documents,1);
    assert.equal(record.journals,1);
  }
  assert.equal(saved.invoice.clearance_status,'pending');
  assert.deepEqual([saved.snapshot.monetaryTotals.taxExclusiveAmount,saved.snapshot.taxTotal.taxAmount,saved.snapshot.monetaryTotals.taxInclusiveAmount],[100,15,115]);
  await mkdir(dir,{recursive:true});
  await writeFile(new URL('standard.xml',dir),saved.xml);
  await writeFile(new URL('snapshot.json',dir),JSON.stringify(saved.snapshot,null,2));
  const chainFiles = [];
  for (const stored of [saved,next]) {
    const row = await one('SELECT final_number,icv,uuid,pih,invoice_hash,xml FROM zatca_prepared_standard_documents WHERE invoice_id=$1',[stored.invoice_id]);
    const filename = `standard-${row.icv}.xml`;
    await writeFile(new URL(filename,dir),row.xml);
    const { xml: _xml, ...metadata } = row;
    chainFiles.push({ filename, ...metadata });
  }
  await writeFile(new URL('chain.json',dir),JSON.stringify(chainFiles,null,2));
  const report = { status:'passed', sameDraft:same.blocked, differentDrafts:different.blocked,
    counters:[1,2,3], newDocuments:3, newJournals:3, pihLinked:true, missingFieldsRollback:true, lostResponseReplay:retried.replayed,
    rollbackAfterWrites:true, companyDenied:true, snapshotFrozen:true, totals:[100,15,115] };
  await writeFile(new URL('report.json',dir),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} finally {
  await seed.close();
}
