import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { main, validateRuntime, validateOwnedContainers, validateStorageProof, validateFinancialEvidence, validateReplayCommand, safeStorageContext, financialSnapshot, scopedFetch, SOURCE, TARGET, MAIN, RECOVERY } from './local-recovery-acceptance.mjs';
const runtime = recovery => ({ projectId: recovery ? TARGET : SOURCE, apiUrl: recovery ? RECOVERY : MAIN, databaseUrl: 'postgresql://postgres:synthetic@127.0.0.1:' + (recovery ? '57322' : '56322') + '/postgres', anonKey: 'synthetic-local-anon-placeholder-not-valid-key', serviceRoleKey: 'synthetic-local-service-placeholder-not-valid-key' });
test('source and recovery runtime ports are distinct, pinned and cannot target hosted services', () => {
  for (const recovery of [false, true]) { assert.equal(validateRuntime(runtime(recovery), recovery).projectId, recovery ? TARGET : SOURCE); assert.throws(() => validateRuntime(runtime(!recovery), recovery)); assert.throws(() => validateRuntime({ ...runtime(recovery), apiUrl: 'https://hosted.supabase.co' }, recovery)); assert.throws(() => validateRuntime({ ...runtime(recovery), databaseUrl: 'postgresql://postgres:synthetic@hosted:57322/postgres' }, recovery)); }
});
test('container proof checks worktree, project, network, exact loopback and API/database ownership', () => {
  const workspace = resolve('synthetic-workspace');
  const rows = [['db','5432/tcp','57322'],['kong','8000/tcp','57321']].map(([service,port,host]) => ({ Name: '/supabase_' + service + '_' + TARGET, State: { Running: true }, Config: { Labels: { 'com.supabase.cli.project': TARGET, 'com.supabase.cli.workdir': resolve(workspace,'.tmp/recovery-target') } }, NetworkSettings: { Networks: { 'erpx-sprint2b-dr-20261205': {} } }, HostConfig: { PortBindings: { [port]: [{ HostIp: '127.0.0.1', HostPort: host }] } } }));
  assert.doesNotThrow(() => validateOwnedContainers(rows,true,workspace));
  for (const alter of [r=>r[0].Config.Labels['com.supabase.cli.workdir']=workspace,r=>r[0].Config.Labels['com.supabase.cli.project']=SOURCE,r=>r[1].HostConfig.PortBindings['8000/tcp'][0].HostIp='0.0.0.0',r=>r[0].NetworkSettings.Networks={}]) { const changed=structuredClone(rows);alter(changed);assert.throws(()=>validateOwnedContainers(changed,true,workspace)); }
});
test('storage recovery proof must retain exact financial company and branch ownership', () => {
  const company='11111111-1111-4111-8111-111111111111',branch='22222222-2222-4222-8222-222222222222';
  const proof={format:'erpx_financial_recovery_storage_v1',projectId:SOURCE,syntheticOnly:true,companyId:company,branchId:branch,userId:company,bucket:'erpx-private-documents',key:company+'/'+branch+'/synthetic.txt',sha256:'a'.repeat(64),bytes:50};
  assert.equal(validateStorageProof(proof,company).companyId,company);
  for(const change of [{projectId:TARGET},{syntheticOnly:false},{key:company+'/'+branch+'/../foreign.txt'},{companyId:branch},{sha256:'invalid'}])assert.throws(()=>validateStorageProof({...proof,...change},company));
});
test('recovery HTTP refuses source, remote, alternate port or URL credentials before fetch', async () => {
  const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error('must not fetch');};
  try {for(const target of [MAIN+'/auth/v1/token','https://hosted.supabase.co/auth/v1/token','http://127.0.0.1:57322/x','http://user:password@127.0.0.1:57321/x'])await assert.rejects(scopedFetch(true)(target));}finally{globalThis.fetch=original;}
  assert.equal(calls,0);
});
test('default plan reads no config, password fixture or Docker state and performs no writes',async()=>{
  const logs=[],log=console.log;console.log=value=>logs.push(JSON.parse(value));try{await main([]);}finally{console.log=log;}
  assert.equal(logs[0].mode,'offline_plan');assert.equal(logs[0].configRead,false);assert.equal(logs[0].writesPerformed,false);
});
const financialFixture = () => {
  const id='11111111-1111-4111-8111-111111111111';
  const ids={companyId:id,openingId:id,invoiceId:id,supplierBillId:id,statementId:id,productId:id,warehouseId:id,bankAccountId:id};
  return {fixture:{companyId:id,ids:{...ids,accounts:{bank:id}}},report:{passed:true,projectId:SOURCE,ids,preClose:{businessDate:'2026-12-05',postedJournalCount:7,trialBalance:{debit:12450,credit:12450},balances:{bank:10125},inventoryQuantity:10}}};
};
test('financial recovery must match sealed original documents and exact accepted exercise totals',()=>{
  const {fixture,report}=financialFixture();assert.equal(validateFinancialEvidence(report,fixture),report);
  for(const change of [{passed:false},{projectId:TARGET},{ids:{...report.ids,openingId:'invalid'}},{preClose:{...report.preClose,postedJournalCount:8}}])assert.throws(()=>validateFinancialEvidence({...report,...change},fixture));
});
test('only a single original completed opening request can be replayed',()=>{
  const {report}=financialFixture(),id=report.ids.openingId;
  const row={request_id:id,record:id,result_id:id,version:3};assert.equal(validateReplayCommand([row],id),row);
  for(const rows of [[],[row,row],[{...row,version:0}],[{...row,request_id:'invalid'}],[{...row,result_id:'22222222-2222-4222-8222-222222222222'}]])assert.throws(()=>validateReplayCommand(rows,id));
});
test('independent financial proof reads only the pinned DR database in a read-only transaction',()=>{
  const {fixture,report}=financialFixture();let called=0;
  const result=financialSnapshot(report,fixture,(binary,args,options)=>{called++;assert.equal(binary,'docker');assert.equal(args[2],'supabase_db_'+TARGET);assert.match(options.input,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);assert.equal(/\b(?:INSERT|UPDATE|DELETE|CALL)\b/.test(options.input),false);return '{"bank":10125}';});
  assert.equal(result.bank,10125);assert.equal(called,1);
  assert.throws(()=>financialSnapshot({...report,ids:{...report.ids,openingId:"x';DELETE"}},fixture,()=>{throw new Error('must not execute');}));
});
test('Storage diagnostics retain only HTTP/error enums and byte/hash comparisons, never message or raw response',()=>{
  const context=safeStorageContext({statusCode:'400',name:'StorageApiError',code:'NoSuchKey',message:'sensitive raw text',originalError:{token:'sensitive'}},undefined,80,false);
  assert.deepEqual(context,{expectedBytes:80,receivedBytes:null,byteCountMatches:false,sha256Matches:false,httpStatus:400,errorCode:'NoSuchKey',errorKind:'StorageApiError'});
  assert.equal(JSON.stringify(context).includes('sensitive'),false);
  const unusual=safeStorageContext({statusCode:'text',name:'raw response contents',code:'invalid raw payload'},80,80,true);
  assert.deepEqual(unusual,{expectedBytes:80,receivedBytes:80,byteCountMatches:true,sha256Matches:true});
});
