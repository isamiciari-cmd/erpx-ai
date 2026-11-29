import { openLocalReceiptPostgres } from './assistant-receipt-postgres.mjs';
import { createAssistantReceiptFixture } from './assistant-receipt-fixture.mjs';
import { chain, fixture } from '../../scripts/zatca-standard-preview.mjs';
import { createLocalStandardIssuer } from '../../scripts/zatca-local-issuance.mjs';

export async function openZatcaIssuanceFixture() {
  if (process.env.ZATCA_LOCAL_PREVIEW !== 'true') throw new Error('ZATCA_LOCAL_PREVIEW=true required.');
  const db = await openLocalReceiptPostgres();
  const seed = await createAssistantReceiptFixture(() => db);
  const { actor } = seed;
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const customer = (await one('SELECT id FROM customers WHERE company_id=$1',[actor.company])).id;
  const product = (await one('SELECT id FROM products WHERE company_id=$1',[actor.company])).id;
  const address = fixture.seller.address;
  await db.query('UPDATE companies SET tax_id=$1 WHERE id=$2',[fixture.seller.vatNumber,actor.company]);
  await db.query('UPDATE customers SET tax_id=$1 WHERE id=$2',[fixture.buyer.vatNumber,customer]);
  await db.query('INSERT INTO zatca_preparation_units(company_id,seller_details,last_hash) VALUES($1,$2,$3)',
    [actor.company,{ address,identification:fixture.seller.identification },chain.previousHash]);
  const completeBuyer = () => db.query('INSERT INTO zatca_preparation_buyers VALUES($1,$2,$3)',
    [actor.company,customer,{address}]);
  const changeBuyer = (name = 'Changed after issue') =>
    db.query('UPDATE customers SET company_name=$1 WHERE id=$2',[name,customer]);
  async function draft() {
    const id = await db.transaction(async tx => {
      await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor.user]);
      await tx.exec('SET LOCAL ROLE authenticated');
      const { rows:[{ result }] } = await tx.query(
        'SELECT public.save_invoice_draft($1,$2,$3,current_date+10,NULL,$4) AS result',
        [actor.company,customer,JSON.stringify([{product_id:product,quantity:1}]),crypto.randomUUID()]);
      return result.invoice_id;
    });
    await db.query("UPDATE invoices SET supply_date=current_date,zatca_payment_means_code='30' WHERE id=$1",[id]);
    return id;
  }
  const invoice = id => one(`SELECT i.*,to_jsonb(c) AS customer,
    (SELECT jsonb_agg(l ORDER BY line_number) FROM invoice_lines l WHERE l.invoice_id=i.id) AS lines,
    (SELECT snapshot FROM zatca_prepared_standard_documents d WHERE d.invoice_id=i.id) AS prepared_standard_snapshot
    FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=$1 AND i.company_id=$2`,[id,actor.company]);
  return { db, ...seed, issue:createLocalStandardIssuer(db), one, draft, invoice, completeBuyer, changeBuyer };
}
