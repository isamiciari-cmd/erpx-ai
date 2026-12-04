import { cp, mkdtemp, mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout } from 'node:timers/promises';

export async function waitForReceiptSessions(database) {
  for (let attempt=0; attempt<80; attempt++) {
    const { rows } = await database.query(`SELECT pid FROM pg_stat_activity
      WHERE datname=current_database() AND state='active' AND wait_event_type='Lock'
        AND query LIKE 'SELECT public.confirm_preview_invoice_receipt(%' ORDER BY pid`);
    if (rows.length === 2) return rows.map(row=>row.pid);
    await setTimeout(50);
  }
  throw new Error('Two independent receipt confirmations did not reach the PostgreSQL lock.');
}

export async function openLocalReceiptPostgres() {
  if (process.env.AI_LOCAL_PREVIEW !== 'true') throw new Error('AI_LOCAL_PREVIEW=true required.');
  const dependencyRoot = process.env.ERPX_QA_POSTGRES_DEPENDENCIES
    ? pathToFileURL(resolve(process.env.ERPX_QA_POSTGRES_DEPENDENCIES) + sep)
    : new URL('../../.tmp/receipt-postgres/node_modules/', import.meta.url);
  const { default: EmbeddedPostgres } = await import(new URL('embedded-postgres/dist/index.js',dependencyRoot));
  const { default: pg } = await import(new URL('pg/lib/index.js',dependencyRoot));
  const reservation = createServer();
  reservation.listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const root = resolve('.tmp/receipt-postgres');
  await mkdir(root,{recursive:true});
  const databaseDir = await mkdtemp(resolve(root,'cluster-'));
  const user = 'erpx_receipt_qa', password = randomUUID() + randomUUID();
  const createCluster = databaseDir => new EmbeddedPostgres({ databaseDir, port, user, password, persistent:true,
    initdbFlags:['--no-locale','--encoding=UTF8'], postgresFlags:['-h','127.0.0.1'],
    onLog:()=>{}, onError:()=>{} });
  const cluster = createCluster(databaseDir);
  await cluster.initialise();
  await cluster.start();
  const createPool = () => new pg.Pool({ host:'127.0.0.1',port,user,password,database:'postgres',
    max:8, connectionTimeoutMillis:5000, options:'-c statement_timeout=20000' });
  const pool = createPool();
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try { await pool.end(); } finally { await cluster.stop(); }
  };
  return {
    pool, exec: sql => pool.query(sql), query: (sql,params) => pool.query(sql,params),
    transaction: async run => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await run({ exec: sql=>client.query(sql), query:(sql,params)=>client.query(sql,params) });
        await client.query('COMMIT');
        return result;
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    },
    close,
    restoreCold: async check => {
      await close();
      const backupRoot = await mkdtemp(resolve(root,'backup-'));
      const backup = resolve(backupRoot,'archive');
      await cp(databaseDir,backup,{recursive:true});
      const restoredPath = resolve(backupRoot,'restore');
      const started = performance.now();
      await cp(backup,restoredPath,{recursive:true});
      const restored = createCluster(restoredPath);
      await restored.start();
      const restoredPool = createPool();
      try {
        await check(restoredPool);
        return (performance.now()-started)/1000;
      } finally {
        try { await restoredPool.end(); } finally { await restored.stop(); }
      }
    },
  };
}
