import assert from 'node:assert/strict';
import { createHmac,randomBytes,randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile,readdir } from 'node:fs/promises';
import { createCanonicalDatabase } from '../inspection/canonical-catalog.mjs';
import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';

const native=process.argv.includes('--native');
const db=native ? await openLocalReceiptPostgres() : (await createCanonicalDatabase()).db;
const [company,foreign,branch,otherBranch,accountant,remoteAccountant,cashier,foreignAdmin,warehouse,product,service,customer,shift]=
  Array.from({length:13},randomUUID);
const one=async (connection,sql,args=[]) => (await connection.query(sql,args)).rows[0];
const as=(actor,run)=>db.transaction(async tx=>{
  await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor ?? '']);
  await tx.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
  return run(tx);
});
const json=async (tx,sql,args)=> (await one(tx,sql,args)).value;

async function verifyFinancialApi(binary,entry) {
  const password=randomUUID();
  const key=randomBytes(36).toString('base64url');
  await db.exec(`CREATE ROLE qa_finance_api LOGIN NOINHERIT PASSWORD '${password}'; GRANT anon,authenticated TO qa_finance_api;`);
  const reservation=createServer().listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const port=reservation.address().port;
  await new Promise(resolve=>reservation.close(resolve));
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!name.toUpperCase().startsWith('PGRST_')));
  const child=spawn(binary,[],{windowsHide:true,stdio:'ignore',env:{
    ...env,PGRST_DB_URI:`postgresql://qa_finance_api:${password}@127.0.0.1:${db.pool.options.port}/postgres`,
    PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:key,
    PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),
  }});
  let spawnError;
  child.on('error',error=>{spawnError=error.code;});
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const api=async (actor,path,body)=>{
    const headers={'Content-Type':'application/json',Prefer:'return=representation'};
    if (actor) {
      const payload=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,role:'authenticated',exp:Math.floor(Date.now()/1000)+360});
      headers.Authorization='Bearer '+payload+'.'+createHmac('sha256',key).update(payload).digest('base64url');
    }
    const response=await fetch(`http://127.0.0.1:${port}/${path}`,{headers,method:body?'POST':'GET',body:JSON.stringify(body),signal:AbortSignal.timeout(3000)});
    return {status:response.status,body:await response.json()};
  };
  try {
    const path='journal_entries?select=id,branch:branches(name),lines:journal_entry_lines(account_id)&status=eq.posted&company_id=eq.'+company;
    let own;
    for (let attempt=0;attempt<40&&!spawnError&&child.exitCode===null;attempt++) {
      try { own=await api(accountant,path); if (own.status===200) break; } catch {}
      await delay(150);
    }
    assert.equal(own?.status,200,'Local financial API did not serve the ledger: '+(spawnError ?? own?.body?.code ?? child.exitCode));
    assert.equal(own.body.length,8);
    assert.ok(own.body.every(row=>row.branch.name==='QA' && row.lines.length>=2));
    for (const actor of [remoteAccountant,foreignAdmin,cashier]) {
      assert.deepEqual(await api(actor,path),{status:200,body:[]});
      assert.equal((await api(actor,'rpc/read_financial_journal_audit',{p_entry:entry})).status,403);
    }
    assert.equal((await api(null,path)).status,401);
    assert.equal((await api(accountant,'journal_entries',{company_id:company,entry_number:'HTTP-BYPASS',entry_date:new Date().toISOString().slice(0,10),status:'posted',created_by:accountant})).status,403);
    assert.equal((await api(accountant,'rpc/read_financial_journal_audit',{p_entry:entry})).body.length,2);
    const cutoff=(await one(db,'SELECT current_date::text AS today')).today;
    assert.deepEqual(await api(accountant,'rpc/preview_receivable_control',{p_company:company,p_as_of:cutoff}),
      {status:200,body:{ledger:0,subledger:0,difference:0}});
    assert.equal((await api(foreignAdmin,'rpc/preview_receivable_control',{p_company:company,p_as_of:cutoff})).status,403);
    assert.equal((await api(cashier,'rpc/set_financial_period',{p_company:company,p_start:cutoff,p_end:cutoff,p_locked:true,p_reason:'Unauthorized'})).status,403);
    console.log('PASS PostgREST journal and line embedding, own scope, branch/company/cashier denial, anonymous denial and direct posting rejection');
  } finally {
    if (child.pid && child.exitCode===null) {
      const stopped=once(child,'exit');
      child.kill();
      await stopped;
    }
  }
}

try {
  if (native) {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
          nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO anon,authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;`);
    const directory=new URL('../../supabase/migrations/',import.meta.url);
    for (const file of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(file,directory),'utf8'));
  }
  await db.query("INSERT INTO public.companies(id,name,currency) VALUES($1,'QA A','SAR'),($2,'QA B','SAR')",[company,foreign]);
  await db.query("INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$3,'QA','A'),($2,$3,'Other branch','B')",[branch,otherBranch,company]);
  for (const [id,name,tenant,location,permissions] of [
    [accountant,'accountant',company,branch,{inventory:true,finance:true}],
    [remoteAccountant,'finance_manager',company,otherBranch,{}],
    [cashier,'cashier',company,branch,{pos_access:true}],
    [foreignAdmin,'admin',foreign,null,{all:true}],
  ]) {
    const role = randomUUID();
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,id+'@qa.test']);
    await db.query('INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,$4)',[role,tenant,name,permissions]);
    await db.query('INSERT INTO public.users(id,company_id,branch_id,role_id,email) VALUES($1,$2,$3,$4,$5)',[id,tenant,location,role,id+'@qa.test']);
  }
  await db.query("INSERT INTO public.warehouses(id,company_id,branch_id,name,code) VALUES($1,$2,$3,'QA stock','QA')",[warehouse,company,branch]);
  await db.query("INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate) VALUES($1,$2,'QA','QA item',100,30,15)",[product,company]);
  await db.query(`INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate,product_type,track_inventory)
    VALUES($1,$2,'QA-SERVICE','QA service',100,0,15,'SERVICE',false)`,[service,company]);
  await db.query("INSERT INTO public.customers(id,company_id,customer_code,company_name) VALUES($1,$2,'QA','QA buyer')",[customer,company]);

  const saveAccount=(actor,tenant,code,type,{id=null,parent=null,posting=true}={})=>as(actor,tx=>json(tx,
    'SELECT public.save_financial_account($1,$2,$3,$3,$4,true,$3,$5,$6) AS value',[tenant,id,code,type,parent,posting]));
  const parent=await saveAccount(accountant,company,'QA-ASSETS','asset',{posting:false});
  const subgroup=await saveAccount(accountant,company,'QA-LIQUID','asset',{posting:false,parent:parent.id});
  const cash=await saveAccount(accountant,company,'ERPX-POS-CASH','asset',{parent:subgroup.id});
  const equity=await saveAccount(accountant,company,'QA-EQUITY','equity');
  const outside=await saveAccount(foreignAdmin,foreign,'QA-OUTSIDE','asset',{posting:false});
  await assert.rejects(saveAccount(accountant,company,'ERPX-POS-CASH','asset'),{code:'23505'});
  await assert.rejects(saveAccount(accountant,company,'QA-ASSETS','asset',{id:parent.id,posting:false,parent:subgroup.id}),/Circular/);
  await assert.rejects(saveAccount(accountant,company,'QA-CROSS','asset',{parent:outside.id}),{code:'23514'});
  await assert.rejects(saveAccount(cashier,company,'QA-NO','asset'),{code:'42501'});

  const {today,yesterday}=await one(db,'SELECT current_date::text AS today,(current_date-1)::text AS yesterday');
  const payload=(title,date,amount)=>({module:'finance_journal',title,record_date:date,amount,
    data:{lines:[{account_id:cash.id,debit:amount,credit:0},{account_id:equity.id,debit:0,credit:amount}]}});
  const saveJournal=(actor,body,status,previous)=>as(actor,tx=>json(tx,
    'SELECT public.save_business_record($1,$2,$3,$4) AS value',
    [company,previous?.id??null,previous?.version??null,{...body,status}]));
  const approve=async body=>{
    const draft=await saveJournal(accountant,body,'draft');
    const submitted=await saveJournal(accountant,body,'submitted',draft);
    return saveJournal(accountant,body,'approved',submitted);
  };
  const opening=payload('Opening balances',yesterday,1000);
  const bad=payload('Imbalance',today,12);
  bad.data.lines[1].credit=11.99;
  await assert.rejects(saveJournal(accountant,bad,'draft'),/must balance/);
  await assert.rejects(saveJournal(cashier,opening,'draft'),{code:'42501'});
  await assert.rejects(db.transaction(async tx=>{
    const failed=await one(tx,`INSERT INTO public.journal_entries(company_id,entry_number,entry_date,status,created_by)
      VALUES($1,'UNBALANCED-QA',current_date,'posted',$2) RETURNING id`,[company,accountant]);
    await tx.query(`INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit_amount,credit_amount,line_number)
      VALUES($1,$2,12,0,1),($1,$3,0,11.99,2)`,[failed.id,cash.id,equity.id]);
  }),{code:'23514'});
  await saveJournal(accountant,opening,'posted',await approve(opening));
  await assert.rejects(db.query('DELETE FROM public.chart_of_accounts WHERE id=$1',[cash.id]),{code:'23503'});
  const receiptKey=randomUUID();
  const receipt=()=>as(accountant,tx=>json(tx,"SELECT public.receive_stock($1,$2,$3,10,'QA goods receipt',$4) AS value",[company,product,warehouse,receiptKey]));
  assert.equal(await receipt(),await receipt());
  await db.query("INSERT INTO public.shifts(id,company_id,branch_id,cashier_id,shift_number,opening_cash) VALUES($1,$2,$3,$4,'QA',0)",[shift,company,branch,cashier]);
  const sale=await as(cashier,tx=>json(tx,
    "SELECT public.complete_pos_sale($1,$2,$3,$4,'cash',$5,$6,0,NULL,$7,$8) AS value",
    [company,branch,cashier,shift,customer,JSON.stringify([{product_id:product,quantity:1}]),randomUUID(),warehouse]));
  assert.equal(sale.total_amount,115);
  const invoice=await as(accountant,tx=>json(tx,
    'SELECT public.save_invoice_draft($1,$2,$3,$4,NULL,$5) AS value',
    [company,customer,JSON.stringify([{product_id:service,quantity:1}]),today,randomUUID()]));
  await as(accountant,tx=>json(tx,'SELECT public.issue_invoice($1) AS value',[invoice.invoice_id]));
  const pay=(amount,id)=>as(accountant,tx=>json(tx,"SELECT public.record_invoice_payment($1,$2,'cash',NULL,$3) AS value",[invoice.invoice_id,amount,id]));
  const first=randomUUID();
  assert.equal((await pay(40,first)).amount_due,75);
  const aging=(actor,tenant)=>as(actor,tx=>tx.query('SELECT invoice_id,outstanding::text FROM public.receivable_aging($1,$2)',[tenant,today]));
  assert.deepEqual((await aging(accountant,company)).rows,[{invoice_id:invoice.invoice_id,outstanding:'75.00'}]);
  assert.deepEqual((await aging(remoteAccountant,company)).rows,[]);
  await assert.rejects(aging(foreignAdmin,company),{code:'42501'});
  assert.equal((await pay(40,first)).amount_due,75);
  assert.equal((await pay(75,randomUUID())).amount_due,0);
  assert.deepEqual((await aging(accountant,company)).rows,[]);
  const shiftResult=await as(cashier,tx=>one(tx,'SELECT * FROM public.close_pos_shift($1,115)',[shift]));
  assert.equal(Number(shiftResult.cash_difference),0);

  const adjustment=payload('Manual decimal adjustment',today,10.01);
  const approved=await approve(adjustment);
  const attempts=native ? await Promise.allSettled([
    saveJournal(accountant,adjustment,'posted',approved),saveJournal(accountant,adjustment,'posted',approved),
  ]) : [await saveJournal(accountant,adjustment,'posted',approved).then(value=>({status:'fulfilled',value}))];
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  if (native) assert.equal(attempts.find(result=>result.status==='rejected').reason.code,'40001');
  else await assert.rejects(saveJournal(accountant,adjustment,'posted',approved),{code:'40001'});
  const {id:manual}=await one(db,'SELECT id FROM public.journal_entries WHERE entry_number=$1',['BR-'+approved.id]);
  const reverse=(actor,reason)=>as(actor,tx=>json(tx,'SELECT public.reverse_manual_journal($1,$2) AS value',[manual,reason]));
  await assert.rejects(reverse(remoteAccountant,'Outside branch'),{code:'42501'});
  await assert.rejects(reverse(foreignAdmin,'Outside tenant'),{code:'42501'});
  assert.equal(await reverse(accountant,'QA correction'),await reverse(accountant,'QA correction'));
  await assert.rejects(reverse(accountant,'Different reason'),{code:'22023'});
  await assert.rejects(db.query('UPDATE public.journal_entries SET description=$2 WHERE id=$1',[manual,'tamper']),{code:'55000'});
  await assert.rejects(db.query('INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit_amount,credit_amount,line_number) VALUES($1,$2,1,0,3)',[manual,cash.id]),{code:'55000'});
  await assert.rejects(as(accountant,tx=>tx.query(`INSERT INTO public.journal_entries(company_id,entry_number,entry_date,status,created_by)
    VALUES($1,'API-BYPASS',current_date,'posted',$2)`,[company,accountant])),{code:'42501'});
  const audit=await as(accountant,tx=>tx.query('SELECT action FROM public.read_financial_journal_audit($1)',[manual]));
  assert.deepEqual(audit.rows,[{action:'financial_posted'},{action:'financial_reversed'}]);
  const source=await as(accountant,tx=>one(tx,"SELECT new_values->>'invoice_id' AS invoice FROM public.read_financial_journal_audit($1)",[sale.journal_entry_id]));
  assert.equal(source.invoice,sale.invoice_id);
  await assert.rejects(as(null,tx=>tx.query('SELECT * FROM public.read_financial_journal_audit($1)',[manual])),{code:'42501'});
  await assert.rejects(as(accountant,tx=>tx.exec("DELETE FROM public.audit_logs WHERE entity_type='journal_entry'")),{code:'42501'});
  for (const actor of [remoteAccountant,foreignAdmin,cashier]) {
    assert.equal((await as(actor,tx=>one(tx,"SELECT count(*)::int AS n FROM public.journal_entries WHERE company_id=$1 AND status='posted'",[company]))).n,0);
    await assert.rejects(as(actor,tx=>tx.query('SELECT * FROM public.read_financial_journal_audit($1)',[manual])),{code:'42501'});
  }

  const report=await as(accountant,tx=>tx.query(`SELECT a.account_code AS code,
    coalesce(sum(l.debit_amount-l.credit_amount) FILTER(WHERE j.entry_date<$2),0)::numeric(15,2)::text AS opening,
    coalesce(sum(l.debit_amount) FILTER(WHERE j.entry_date>=$2),0)::numeric(15,2)::text AS debit,
    coalesce(sum(l.credit_amount) FILTER(WHERE j.entry_date>=$2),0)::numeric(15,2)::text AS credit,
    sum(l.debit_amount-l.credit_amount)::numeric(15,2)::text AS closing
    FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id JOIN public.chart_of_accounts a ON a.id=l.account_id
    WHERE j.company_id=$1 AND j.status='posted' GROUP BY a.account_code ORDER BY a.account_code`,[company,today]));
  const expected={
    'ERPX-AR':['0.00','115.00','115.00','0.00'],
    'ERPX-GRN-CLEARING':['0.00','0.00','300.00','-300.00'],
    'ERPX-POS-CASH':['1000.00','240.01','10.01','1230.00'],
    'ERPX-POS-COGS':['0.00','30.00','0.00','30.00'],
    'ERPX-POS-SALES':['0.00','0.00','200.00','-200.00'],
    'ERPX-POS-STOCK':['0.00','300.00','30.00','270.00'],
    'ERPX-POS-VAT':['0.00','0.00','30.00','-30.00'],
    'QA-EQUITY':['-1000.00','10.01','10.01','-1000.00'],
  };
  assert.deepEqual(Object.fromEntries(report.rows.map(row=>[row.code,[row.opening,row.debit,row.credit,row.closing]])),expected);
  const totals=await one(db,`SELECT count(DISTINCT j.id)::int AS journals,sum(l.debit_amount)::text AS debit,sum(l.credit_amount)::text AS credit,
    (SELECT count(*)::int FROM public.audit_logs WHERE company_id=$1 AND entity_type='journal_entry') AS events
    FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id WHERE j.company_id=$1`,[company]);
  assert.deepEqual(totals,{journals:8,debit:'1695.02',credit:'1695.02',events:8});
  const manager=randomUUID(), periodRole=randomUUID();
  await db.query("INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,'qa_period_admin','{\"all\":true}')",[periodRole,company]);
  await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[manager,manager+'@qa.test']);
  await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)',[manager,company,periodRole,manager+'@qa.test']);
  const period=(actor,locked,reason)=>as(actor,tx=>one(tx,'SELECT public.set_financial_period($1,$2,$2,$3,$4) AS id',[company,today,locked,reason]));
  const periodId=await period(manager,true,'QA lock');
  const control=await as(accountant,tx=>json(tx,'SELECT public.preview_receivable_control($1,$2) AS value',[company,today]));
  assert.deepEqual(control,{ledger:0,subledger:0,difference:0});
  const closing=await as(manager,tx=>json(tx,'SELECT public.preview_financial_close($1,$2) AS value',[company,periodId.id]));
  assert.equal(closing.imbalanced,0);
  assert.deepEqual(closing.outstanding_controls,['payables','inventory','bank','accountant_approval']);
  await assert.rejects(as(foreignAdmin,tx=>tx.query('SELECT public.preview_financial_close($1,$2)',[company,periodId.id])),{code:'42501'});
  assert.deepEqual(await period(manager,true,'QA lock'),periodId);
  const pending=payload('Blocked entry',today,1);
  const pendingApproved=await approve(pending);
  await assert.rejects(saveJournal(accountant,pending,'posted',pendingApproved),{code:'55000'});
  await assert.rejects(as(accountant,tx=>tx.query("SELECT public.receive_stock($1,$2,$3,1,'blocked',$4)",[company,product,warehouse,randomUUID()])),{code:'55000'});
  await assert.rejects(period(accountant,false,'Unauthorized'),{code:'42501'});
  assert.equal(await one(db,'SELECT count(*)::int AS n FROM public.journal_entries WHERE company_id=$1',[company]).then(row=>row.n),8);
  assert.equal((await one(db,'SELECT quantity_available::int AS n FROM public.inventory WHERE product_id=$1',[product])).n,9);
  await period(manager,false,'Approved QA reopen');
  assert.equal((await one(db,"SELECT count(*)::int AS n FROM public.audit_logs WHERE entity_id=$1 AND action='financial_period_reopened'",[periodId.id])).n,1);
  const openingRequest=randomUUID();
  const intake=(actor,request,lines)=>as(actor,tx=>json(tx,
    'SELECT public.prepare_opening_journal($1,$2,$3,$4) AS value',[company,yesterday,request,JSON.stringify(lines)]));
  await assert.rejects(intake(manager,randomUUID(),bad.data.lines),/must balance/);
  const openingDraft=await intake(manager,openingRequest,opening.data.lines);
  assert.equal(openingDraft.status,'draft');
  assert.equal((await intake(manager,openingRequest,opening.data.lines)).id,openingDraft.id);
  await assert.rejects(intake(manager,randomUUID(),opening.data.lines),{code:'23505'});
  await assert.rejects(intake(accountant,openingRequest,opening.data.lines),{code:'42501'});
  if (native) {
    let release, announce;
    const holding=new Promise(resolve=>{announce=resolve;});
    const finish=new Promise(resolve=>{release=resolve;});
    const locker=as(manager,async tx=>{
      await tx.query("SELECT public.set_financial_period($1,$2,$2,true,'QA concurrent lock')",[company,today]);
      announce();
      await finish;
    });
    await Promise.race([holding,locker]);
    const posting=saveJournal(accountant,pending,'posted',pendingApproved).then(()=>null,error=>error.code);
    let waited=false;
    try {
      for (let attempt=0;attempt<40&&!waited;attempt++) {
        waited=(await one(db,`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE pid<>pg_backend_pid()
          AND wait_event='advisory' AND query LIKE 'SELECT public.save_business_record%') AS waiting`)).waiting;
        if (!waited) await delay(50);
      }
    } finally { release(); }
    await locker;
    assert.ok(waited,'Concurrent posting did not reach the advisory lock');
    assert.equal(await posting,'55000');
    await period(manager,false,'QA reopen after concurrent test');
  }
  console.log('PASS scoped aging, idempotent lock, journal and inventory rollback, and audited reopening');
  if (native && process.env.ERPX_QA_POSTGREST_BINARY) await verifyFinancialApi(process.env.ERPX_QA_POSTGREST_BINARY,manual);
  await db.query('UPDATE public.users SET role_id=(SELECT role_id FROM public.users WHERE id=$2) WHERE id=$1',[accountant,cashier]);
  assert.equal((await as(accountant,tx=>one(tx,"SELECT count(*)::int AS n FROM public.journal_entries WHERE company_id=$1 AND status='posted'",[company]))).n,0);
  await assert.rejects(as(accountant,tx=>tx.query('SELECT * FROM public.read_financial_journal_audit($1)',[manual])),{code:'42501'});
  console.log(JSON.stringify({environment:native?'native PostgreSQL':'PGlite',...totals,shiftVariance:0,cashSale:sale.total_amount,balances:expected}));
} catch (error) {
  console.error(error.message,error.code ?? '',error.where ?? '',error instanceof assert.AssertionError ? error.stack : '');
  process.exitCode=1;
} finally { await db.close(); }
