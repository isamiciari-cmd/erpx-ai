import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openZatcaIssuanceFixture } from './zatca-issuance-fixture.mjs';
import { clearStandardSimulation } from '../../supabase/functions/_shared/zatcaSimulation.ts';
import { clearedInvoiceContent, standardClearancePayload } from '../../supabase/functions/_shared/zatcaPayload.ts';

const fixture = await openZatcaIssuanceFixture();
const { db, actor, other, one, issue, draft, completeBuyer } = fixture;
const report = {};
const counts = () => one(`SELECT (SELECT count(*)::int FROM invoices) AS invoices,
  (SELECT count(*)::int FROM journal_entries) AS journals,
  (SELECT last_icv::int FROM zatca_preparation_units WHERE company_id=$1) AS icv`, [actor.company]);
try {
  await completeBuyer();
  const documents = [];
  for (let i = 0; i < 3; i++) documents.push(await issue(actor,await draft()));
  const before = await counts();
  await db.transaction(async tx => {
    await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[other.user]);
    await tx.exec('SET LOCAL ROLE authenticated');
    const { rows } = await tx.query('SELECT * FROM zatca_prepared_standard_documents');
    assert.deepEqual(rows,[]);
  });

  for (const [expected, document] of ['accepted','rejected','unknown'].map((status,index) => [status,documents[index]])) {
    const { invoice } = document;
    const { body:payload } = standardClearancePayload(invoice,document);
    assert.equal(Buffer.from(payload.invoice,'base64').toString('utf8'),document.xml);
    assert.equal(payload.invoiceHash,document.invoice_hash);
    assert.equal(payload.uuid,document.uuid);
    const authorityXml = document.xml.replace('</Invoice>','<!-- synthetic authority archive --></Invoice>');
    const authorityEncoded = Buffer.from(authorityXml).toString('base64');
    let sends = 0;
    const submit = () => clearStandardSimulation({
      payload,
      claim: async () => {
        const claim = await one(`INSERT INTO zatca_submissions(company_id,invoice_id,environment)
          VALUES($1,$2,'simulation') ON CONFLICT(invoice_id,environment) DO NOTHING RETURNING id`,[actor.company,invoice.id]);
        if (claim) return { created:true, id:claim.id };
        const row = await one("SELECT status FROM zatca_submissions WHERE invoice_id=$1 AND environment='simulation'",[invoice.id]);
        return { created:false, status:row.status };
      },
      send: async sent => {
        sends++;
        assert.deepEqual(sent,payload);
        if (expected === 'unknown') throw new Error('simulated lost response');
        return expected === 'accepted'
          ? Response.json({ clearanceStatus:'CLEARED',clearedInvoice:authorityEncoded,
            validationResults:{warningMessages:[{code:'QA-WARN',message:'private fixture detail'}]} })
          : Response.json({ clearanceStatus:'NOT_CLEARED',
            validationResults:{errorMessages:[{code:'QA-REJECT',message:'private fixture detail'}]} },{status:400});
      },
      save: (id,status,body) => db.transaction(async tx => {
        await tx.exec('SET LOCAL ROLE service_role');
        await tx.query('SELECT public.record_zatca_simulation_clearance($1,$2,$3,$4,$5)',[actor.company,invoice.id,id,status,body]);
      }),
    });
    const initial = await submit();
    assert.equal(initial.status,expected);
    assert.equal(JSON.stringify(initial).includes('private fixture detail'),false);
    assert.deepEqual(await submit(),{status:expected,repeated:true});
    assert.equal(sends,1);
    const row = await one(`SELECT i.clearance_status,s.status,s.response FROM invoices i JOIN zatca_submissions s
      ON s.invoice_id=i.id WHERE i.id=$1 AND i.company_id=$2`,[invoice.id,actor.company]);
    const downloaded = row.clearance_status === 'cleared' && row.status === 'accepted'
      ? clearedInvoiceContent(row.response,invoice.uuid) : null;
    assert.equal(downloaded,expected === 'accepted' ? authorityEncoded : null);
    if (downloaded) assert.equal(Buffer.from(downloaded,'base64').toString('utf8'),authorityXml);
    report[expected] = { providerCalls:sends,downloadBytesMatch:downloaded !== null,replayed:true,
      warnings:initial.warnings,errors:initial.errors };
  }
  await assert.rejects(issue(other,documents[0].invoice.id),{code:'42501'});
  assert.deepEqual(await counts(),before);
  const result = { mode:'local-mocked-authority',...report,invoiceJournalIcvBeforeAndAfter:before };
  const output = new URL('../../.tmp/zatca-clearance/',import.meta.url);
  await mkdir(output,{recursive:true});
  await writeFile(new URL('report.json',output),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
} finally {
  await fixture.close();
}
