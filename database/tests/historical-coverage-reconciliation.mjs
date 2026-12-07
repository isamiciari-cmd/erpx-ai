/** Ports the eight historical coverage intents without executing original-tree tests
 * or unadopted historical SQL. --integrated reads only the adjacent integration
 * migration source and creates a disposable in-memory PostgreSQL engine.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const integrated = process.argv.includes('--integrated');
const base = integrated
  ? new URL('../../../phase1-integrated/', import.meta.url)
  : new URL('../../', import.meta.url);
const { createCanonicalDatabase } = await import(
  new URL('database/inspection/canonical-catalog.mjs', base)
);
const { db, migrations } = await createCanonicalDatabase();
const directory = new URL('supabase/migrations/', base);
const followup = new URL(
  '../../supabase/migrations/20261205010007_restore_historical_security_regressions.sql',
  import.meta.url,
);
let followupSql = '';
try {
  followupSql = await readFile(followup, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
let passed = 0;
const failures = [];
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const check = async (name, run) => {
  try {
    await run();
    passed++;
    console.log('PASS ' + name);
  } catch (error) {
    failures.push({ name, message: error.message, code: error.code });
    console.error('FAIL ' + name + ': ' + error.message);
  }
};
const as = (actor, run, role = actor ? 'authenticated' : 'anon') =>
  db.transaction(async (tx) => {
    await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor || '']);
    await tx.exec('SET LOCAL ROLE ' + role);
    return run(tx);
  });
const first = async (tx, sql, params = []) => (await tx.query(sql, params)).rows[0];
const id = () => randomUUID();
const [
  company,
  foreign,
  admin,
  viewer,
  cashier,
  foreignAdmin,
  adminRole,
  viewerRole,
  cashierRole,
  foreignRole,
  branch,
  warehouse,
  product,
  shift,
  request,
] = Array.from({ length: 15 }, id);
try {
  assert.ok(
    migrations.length >= 34,
    'Use --integrated until this regression runner is merged into the integrated canonical baseline.',
  );
  if (followupSql && !migrations.some((name) => name.startsWith('20261205010007')))
    await db.exec(followupSql);
  await db.query(
    "INSERT INTO public.companies(id,name,currency) VALUES($1,'Coverage A','SAR'),($2,'Coverage B','SAR')",
    [company, foreign],
  );
  await db.query(
    "INSERT INTO public.branches(id,company_id,name,code) VALUES($1,$2,'Coverage branch','COV')",
    [branch, company],
  );
  for (const [user, tenant, location, role, roleName, permissions] of [
    [admin, company, null, adminRole, 'admin', { all: true }],
    [viewer, company, null, viewerRole, 'viewer', { read: true }],
    [cashier, company, branch, cashierRole, 'cashier', { pos_access: true }],
    [foreignAdmin, foreign, null, foreignRole, 'admin', { all: true }],
  ]) {
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [
      user,
      user + '@synthetic.test',
    ]);
    await db.query('INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,$3,$4)', [
      role,
      tenant,
      roleName,
      permissions,
    ]);
    await db.query(
      'INSERT INTO public.users(id,company_id,branch_id,role_id,email) VALUES($1,$2,$3,$4,$5)',
      [user, tenant, location, role, user + '@synthetic.test'],
    );
  }
  await check(
    'historical 1: trusted notifications retain recipient read/update and reject client creation',
    async () => {
      for (const actor of [null, admin])
        await assert.rejects(
          as(actor, (tx) =>
            tx.query("INSERT INTO public.notifications(user_id,title) VALUES($1,'Coverage')", [
              viewer,
            ]),
          ),
          { code: '42501' },
        );
      await as(
        null,
        (tx) =>
          tx.query("INSERT INTO public.notifications(user_id,title) VALUES($1,'Coverage')", [
            viewer,
          ]),
        'service_role',
      );
      assert.equal(
        (await as(foreignAdmin, (tx) => tx.query('SELECT id FROM public.notifications'))).rows
          .length,
        0,
      );
      assert.equal(
        (
          await as(viewer, (tx) =>
            first(tx, 'UPDATE public.notifications SET is_read=true RETURNING is_read'),
          )
        ).is_read,
        true,
      );
    },
  );
  await check(
    'historical 2: trigger EXECUTE ACLs stay closed while trusted company checks remain usable',
    async () => {
      for (const [signature, allowed] of [
        ['public.business_can_access(uuid,text,boolean)', true],
        ['public.erpx_guard_user_security_fields()', false],
        ['public.trg_payment_recalculate_invoice()', false],
      ]) {
        assert.deepEqual(
          await one(
            `SELECT has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated,
    EXISTS(SELECT FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') public FROM pg_proc p WHERE p.oid=$1::regprocedure`,
            [signature],
          ),
          { anon: false, authenticated: allowed, public: false },
        );
      }
      const value = await as(admin, (tx) =>
        first(
          tx,
          "SELECT public.business_can_access($1,'finance_invoices',true) own,public.business_can_access($2,'finance_invoices',true) foreign_company",
          [company, foreign],
        ),
      );
      assert.deepEqual(value, { own: true, foreign_company: false });
    },
  );
  await check(
    'historical 3: canonical grant replay preserves an installed DDL event trigger',
    async () => {
      await db.exec(`CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN ALTER TABLE public.coverage_event_fixture ENABLE ROW LEVEL SECURITY;END$$;
   GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO anon,authenticated;
   CREATE EVENT TRIGGER coverage_event_trigger ON ddl_command_end WHEN TAG IN('CREATE TABLE') EXECUTE FUNCTION public.rls_auto_enable();`);
      try {
        await db.exec(
          await readFile(
            new URL('20261129000200_restrict_advisor_confirmed_grants.sql', directory),
            'utf8',
          ),
        );
        assert.deepEqual(
          await one(
            "SELECT has_function_privilege('anon','public.rls_auto_enable()','EXECUTE') anon,has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE') authenticated",
          ),
          { anon: false, authenticated: false },
        );
        await db.exec('CREATE TABLE public.coverage_event_fixture(id int)');
        assert.equal(
          (
            await one(
              "SELECT relrowsecurity FROM pg_class WHERE oid='public.coverage_event_fixture'::regclass",
            )
          ).relrowsecurity,
          true,
        );
      } finally {
        await db.exec(
          'DROP EVENT TRIGGER IF EXISTS coverage_event_trigger;DROP FUNCTION IF EXISTS public.rls_auto_enable();DROP TABLE IF EXISTS public.coverage_event_fixture',
        );
      }
    },
  );
  await check(
    'historical 4: optional legacy item-code and timestamp triggers ignore a hostile search path',
    async () => {
      // Whitespace/case outside literals is harmless; the hardened rewrite must
      // replace this entire body rather than depend on lowercase nextval text.
      const legacyBody =
        "BEGIN IF NEW.item_code IS NULL OR btrim(NEW.item_code)='' THEN NEW.item_code:='ITM-'||extract(year from current_date)::integer::text||'-'||lpad(NEXTVAL ( 'product_item_code_seq' )::text,6,'0');END IF;RETURN NEW;END";
      await db.exec(`CREATE SEQUENCE public.product_item_code_seq START 42;CREATE SCHEMA coverage_shadow;CREATE SEQUENCE coverage_shadow.product_item_code_seq START 900;
   CREATE FUNCTION public.generate_product_item_code() RETURNS trigger LANGUAGE plpgsql AS $$${legacyBody}$$;
   CREATE TRIGGER coverage_item_code BEFORE INSERT ON public.products FOR EACH ROW EXECUTE FUNCTION public.generate_product_item_code();
   CREATE TRIGGER coverage_product_timestamp BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`);
      if (followupSql) {
        await db.exec(followupSql);
        await db.exec(followupSql);
      }
      await db.exec('SET search_path=coverage_shadow,public');
      try {
        const rows = (
          await db.query(
            "INSERT INTO public.products(company_id,sku,product_name,unit_price,item_code) VALUES($1,'PATH-A','Coverage',1,NULL),($1,'PATH-B','Coverage',1,'  '),($1,'PATH-C','Coverage',1,'MANUAL') RETURNING item_code,extract(year from current_date)::int AS year",
            [company],
          )
        ).rows;
        assert.deepEqual(
          rows.map((row) => row.item_code),
          [`ITM-${rows[0].year}-000042`, `ITM-${rows[0].year}-000043`, 'MANUAL'],
        );
        assert.equal(
          (await one('SELECT NOT is_called untouched FROM coverage_shadow.product_item_code_seq'))
            .untouched,
          true,
        );
        assert.equal(
          (
            await one(
              "UPDATE public.products SET updated_at='2000-01-01' WHERE sku='PATH-A' RETURNING updated_at=now() correct",
            )
          ).correct,
          true,
        );
        assert.equal(
          (
            await one(
              "UPDATE public.companies SET updated_at='2000-01-01' WHERE id=$1 RETURNING updated_at=now() correct",
              [company],
            )
          ).correct,
          true,
        );
        if (followupSql) {
          assert.equal(
            (
              await one(
                "SELECT count(*)::int n FROM pg_proc WHERE oid IN('public.update_updated_at_column()'::regprocedure,'public.set_updated_at()'::regprocedure,'public.generate_product_item_code()'::regprocedure) AND 'search_path=\"\"'=ANY(proconfig)",
              )
            ).n,
            3,
          );
          assert.match(
            (
              await one(
                "SELECT prosrc FROM pg_proc WHERE oid='public.generate_product_item_code()'::regprocedure",
              )
            ).prosrc,
            /pg_catalog\.nextval\('public\.product_item_code_seq'::pg_catalog\.regclass\)/,
          );
          for (const prefix of ['itm-', 'IT M-']) {
            await db.exec(
              `CREATE OR REPLACE FUNCTION public.generate_product_item_code() RETURNS trigger LANGUAGE plpgsql AS $$${legacyBody.replace("'ITM-'", "'" + prefix + "'")}$$`,
            );
            await assert.rejects(db.exec(followupSql), { code: '55000' });
            await db.exec('ROLLBACK');
          }
          await db.exec(
            "CREATE OR REPLACE FUNCTION public.generate_product_item_code() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.item_code:='UNREVIEWED';RETURN NEW;END$$",
          );
          await assert.rejects(db.exec(followupSql), { code: '55000' });
          await db.exec('ROLLBACK');
        }
      } finally {
        await db.exec(
          'RESET search_path;DROP TRIGGER coverage_item_code ON public.products;DROP TRIGGER coverage_product_timestamp ON public.products;DROP FUNCTION public.generate_product_item_code();DROP SEQUENCE public.product_item_code_seq;DROP SCHEMA coverage_shadow CASCADE',
        );
      }
    },
  );
  await check(
    'historical 5: suspended-company settings reject the administrator and cashier cannot edit settings',
    async () => {
      const eventsBefore = await one(
        'SELECT count(*)::int n FROM public.company_setting_events WHERE company_id=$1',
        [company],
      );
      await db.query("UPDATE public.companies SET status='suspended' WHERE id=$1", [company]);
      try {
        await assert.rejects(
          as(admin, (tx) =>
            tx.query(
              "SELECT public.update_company_settings($1,'Denied change',NULL,NULL,'SAR','Asia/Riyadh')",
              [company],
            ),
          ),
          /administrator required/i,
        );
        assert.equal(
          (await one('SELECT name FROM public.companies WHERE id=$1', [company])).name,
          'Coverage A',
        );
      } finally {
        await db.query(
          "UPDATE public.companies SET status='active',name='Coverage A' WHERE id=$1",
          [company],
        );
      }
      await assert.rejects(
        as(cashier, (tx) =>
          tx.query(
            "SELECT public.update_company_settings($1,'Denied cashier',NULL,NULL,'SAR','Asia/Riyadh')",
            [company],
          ),
        ),
        /administrator required/i,
      );
      assert.deepEqual(
        await one('SELECT count(*)::int n FROM public.company_setting_events WHERE company_id=$1', [
          company,
        ]),
        eventsBefore,
      );
    },
  );
  await check(
    'historical 6: native helper relocation preserves logo policy OID/ACL and tenant/role access',
    async () => {
      const before = await one(
        "SELECT oid,proacl::text acl FROM pg_proc WHERE oid='public.can_edit_company_logo(uuid)'::regprocedure",
      );
      // Model the historical migration operation in this disposable engine only;
      // no unadopted SQL file is imported and no deployed helper naming is prescribed.
      await db.exec(
        'CREATE SCHEMA coverage_private;REVOKE ALL ON SCHEMA coverage_private FROM PUBLIC,anon,authenticated;ALTER FUNCTION public.can_edit_company_logo(uuid) SET SCHEMA coverage_private',
      );
      try {
        const after = await one(
          "SELECT oid,proacl::text acl,has_schema_privilege('authenticated','coverage_private','USAGE') client_usage FROM pg_proc WHERE oid='coverage_private.can_edit_company_logo(uuid)'::regprocedure",
        );
        assert.deepEqual(after, { ...before, client_usage: false });
        await as(admin, (tx) =>
          tx.query(
            "INSERT INTO public.company_logos(company_id,image_data) VALUES($1,'data:image/png;base64,iVBORw0KGgo=')",
            [company],
          ),
        );
        assert.equal(
          (await as(viewer, (tx) => tx.query('SELECT company_id FROM public.company_logos'))).rows
            .length,
          1,
        );
        assert.equal(
          (
            await as(viewer, (tx) =>
              tx.query('DELETE FROM public.company_logos RETURNING company_id'),
            )
          ).rows.length,
          0,
        );
        assert.equal(
          (await as(foreignAdmin, (tx) => tx.query('SELECT company_id FROM public.company_logos')))
            .rows.length,
          0,
        );
        await assert.rejects(
          as(viewer, (tx) =>
            tx.query('SELECT coverage_private.can_edit_company_logo($1)', [company]),
          ),
          { code: '42501' },
        );
      } finally {
        await db.exec(
          'ALTER FUNCTION coverage_private.can_edit_company_logo(uuid) SET SCHEMA public;DROP SCHEMA coverage_private',
        );
      }
    },
  );
  await check(
    'historical 7: unsupported checkout cannot post; current replay preserves all source IDs/counts after closing shift',
    async () => {
      const signature =
        'public.complete_pos_sale(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,text)';
      await db.exec(`CREATE FUNCTION ${signature} RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN RAISE EXCEPTION 'Use checkout with a stable idempotency key; update the application before completing a sale' USING ERRCODE='22023'; END$$;
   REVOKE EXECUTE ON FUNCTION ${signature} FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION ${signature} TO authenticated,service_role;`);
      await db.exec(
        await readFile(
          new URL('20261204000200_demote_legacy_checkout_stub.sql', directory),
          'utf8',
        ),
      );
      assert.equal(
        (await one(`SELECT prosecdef FROM pg_proc WHERE oid='${signature}'::regprocedure`))
          .prosecdef,
        false,
      );
      await assert.rejects(
        as(cashier, (tx) =>
          tx.query(
            'SELECT ' +
              signature.slice(0, signature.indexOf('(')) +
              '(NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::text,NULL::jsonb,NULL::uuid,0::numeric,NULL::text)',
          ),
        ),
        { code: '22023' },
      );
      assert.equal(
        (
          await one(
            "SELECT has_function_privilege('authenticated','public.complete_pos_sale(uuid,uuid,uuid,uuid,text,uuid,jsonb,numeric,text,uuid,uuid)','EXECUTE') allowed",
          )
        ).allowed,
        true,
      );
      // Exercise historical ACL revocation as isolated fixture DDL. This does
      // not change the deployed canonical error-only invoker policy.
      await db.exec(`REVOKE EXECUTE ON FUNCTION ${signature} FROM authenticated`);
      await assert.rejects(
        as(cashier, (tx) =>
          tx.query(
            'SELECT ' +
              signature.slice(0, signature.indexOf('(')) +
              '(NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::text,NULL::jsonb,NULL::uuid,0::numeric,NULL::text)',
          ),
        ),
        { code: '42501' },
      );
      assert.equal(
        (
          await one(
            `SELECT has_function_privilege('service_role','${signature}','EXECUTE') allowed`,
          )
        ).allowed,
        true,
      );
      await db.query(
        "INSERT INTO public.warehouses(id,company_id,branch_id,name,code) VALUES($1,$2,$3,'Coverage','COV')",
        [warehouse, company, branch],
      );
      await db.query(
        "INSERT INTO public.products(id,company_id,sku,product_name,unit_price,cost_price,vat_rate) VALUES($1,$2,'CHECKOUT','Coverage product',100,30,15)",
        [product, company],
      );
      await as(admin, (tx) =>
        tx.query("SELECT public.receive_stock($1,$2,$3,2,'Coverage stock',$4)", [
          company,
          product,
          warehouse,
          id(),
        ]),
      );
      await db.query(
        "INSERT INTO public.shifts(id,company_id,branch_id,cashier_id,shift_number,opening_cash) VALUES($1,$2,$3,$4,'COVERAGE',0)",
        [shift, company, branch, cashier],
      );
      const checkout = () =>
        as(
          cashier,
          async (tx) =>
            (
              await first(
                tx,
                "SELECT public.complete_pos_sale($1,$2,$3,$4,'cash',NULL,$5,0,NULL,$6,$7) value",
                [
                  company,
                  branch,
                  cashier,
                  shift,
                  JSON.stringify([{ product_id: product, quantity: 1 }]),
                  request,
                  warehouse,
                ],
              )
            ).value,
        );
      const sale = await checkout();
      await as(cashier, (tx) => tx.query('SELECT public.close_pos_shift($1,115)', [shift]));
      const totals = () =>
        one(
          'SELECT(SELECT count(*) FROM public.payments) payments,(SELECT count(*) FROM public.inventory_movements) movements,(SELECT count(*) FROM public.journal_entries) journals',
        );
      const snapshot = await totals(),
        replay = await checkout();
      for (const key of ['sale_id', 'invoice_id', 'payment_id', 'journal_entry_id'])
        assert.equal(replay[key], sale[key]);
      assert.deepEqual(await totals(), snapshot);
    },
  );
  await check(
    'historical 8: permission lookup uses assigned role IDs and cannot read another identity or same-name foreign role',
    async () => {
      const otherCashierRole = id(),
        otherCashier = id();
      await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [
        otherCashier,
        otherCashier + '@synthetic.test',
      ]);
      await db.query(
        "INSERT INTO public.roles(id,company_id,name,permissions) VALUES($1,$2,'cashier','{\"qa.foreign\":true}')",
        [otherCashierRole, foreign],
      );
      await db.query('INSERT INTO public.users(id,company_id,role_id,email) VALUES($1,$2,$3,$4)', [
        otherCashier,
        foreign,
        otherCashierRole,
        otherCashier + '@synthetic.test',
      ]);
      await db.query(
        'INSERT INTO public.user_roles(user_id,role_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [cashier, otherCashierRole],
      );
      const permissions = (actor) =>
        as(actor, (tx) =>
          tx.query('SELECT permission_key FROM public.get_user_permissions($1)', [actor]),
        );
      const own = (await permissions(cashier)).rows.map((row) => row.permission_key);
      assert.equal(own.includes('qa.foreign'), false);
      assert.ok(own.includes('pos_access'));
      for (const name of ['get_user_roles', 'get_user_permissions'])
        assert.equal(
          (
            await as(cashier, (tx) =>
              tx.query('SELECT * FROM public.' + name + '($1)', [otherCashier]),
            )
          ).rows.length,
          0,
        );
      assert.equal(
        (await permissions(otherCashier)).rows.some((row) => row.permission_key === 'qa.foreign'),
        true,
      );
    },
  );
  console.log(
    JSON.stringify({
      canonicalMigrations: migrations.length,
      followupApplied: Boolean(followupSql),
      historicalGroups: 8,
      passed,
      failures,
      originalTreeExecuted: false,
      originalTreeModified: false,
      unadoptedHistoricalMigrationFilesApplied: false,
    }),
  );
  if (failures.length) process.exitCode = 1;
} catch (error) {
  console.error('FAIL', error.message, error.code || '', error.where || '');
  process.exitCode = 1;
} finally {
  await db.close();
}
