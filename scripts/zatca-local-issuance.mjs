import { createHash, randomUUID } from 'node:crypto';
import { standardInvoiceDocument } from '../supabase/functions/_shared/zatcaStandardXml.ts';

const deny = () => Object.assign(new Error('Invoice is unavailable to this account.'), { code: '42501' });

export function createLocalStandardIssuer(database) {
  if (process.env.ZATCA_LOCAL_PREVIEW !== 'true') throw new Error('ZATCA_LOCAL_PREVIEW=true required.');
  return (actor, invoiceId, hooks = {}) => database.transaction(async tx => {
    const one = async (sql, params = []) => (await tx.query(sql, params)).rows[0];
    await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor.user]);
    const { allowed } = await one("SELECT public.business_can_access($1,'finance_invoices',true) AS allowed", [actor.company]);
    if (!allowed) throw deny();
    const invoice = await one('SELECT * FROM invoices WHERE id=$1 AND company_id=$2 FOR UPDATE',[invoiceId,actor.company]);
    if (!invoice) throw deny();
    const previous = await one('SELECT * FROM zatca_prepared_standard_documents WHERE invoice_id=$1 AND company_id=$2',[invoiceId,actor.company]);
    if (previous) return { invoice, ...previous, replayed:true };
    if (invoice.status !== 'draft' || invoice.invoice_subtype !== '01' || invoice.invoice_type_code !== '388') {
      throw new Error('Only a draft standard tax invoice can be prepared.');
    }
    const unit = await one('SELECT * FROM zatca_preparation_units WHERE company_id=$1 FOR UPDATE',[actor.company]);
    if (!unit) throw new Error('An EGS unit must be configured.');
    const seller = await one(`SELECT coalesce(nullif(to_jsonb(c)->>'legal_name',''),c.name) AS name,tax_id
      FROM companies c WHERE id=$1 FOR SHARE`,[actor.company]);
    const buyer = await one(`SELECT c.company_name,c.tax_id,p.details FROM customers c
      LEFT JOIN zatca_preparation_buyers p ON p.customer_id=c.id AND p.company_id=c.company_id
      WHERE c.id=$1 AND c.company_id=$2 FOR SHARE OF c`,[invoice.customer_id,actor.company]);
    if (!buyer) throw deny();
    const { rows } = await tx.query(`SELECT l.*,p.unit_of_measure,
      round(l.quantity*l.unit_price,2)-coalesce(l.discount_amount,0) AS prepared_net,
      round((round(l.quantity*l.unit_price,2)-coalesce(l.discount_amount,0))*l.vat_rate/100,2) AS prepared_tax
      FROM invoice_lines l
      LEFT JOIN products p ON p.id=l.product_id AND p.company_id=$2
      WHERE l.invoice_id=$1 ORDER BY l.line_number FOR UPDATE OF l`,[invoiceId,actor.company]);
    const clock = await one("SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD') AS date, to_char(transaction_timestamp() AT TIME ZONE 'UTC','HH24:MI:SS') AS time");
    const supplyDate = invoice.supply_date ? new Date(invoice.supply_date).toISOString().slice(0,10) : '';
    const uuid = randomUUID();
    const counter = Number(unit.last_icv) + 1;
    const final = 'INV-Z-' + counter;
    const numeric = value => Number(value ?? 0);
    const lines = rows.map(line => {
      const rate = numeric(line.vat_rate);
      if (rate !== 15) throw new Error('Local standard preparation currently supports VAT at 15% only.');
      return { id:line.id, lineNumber:line.line_number, itemName:line.description, quantity:numeric(line.quantity),
        unitCode:line.unit_of_measure === 'pcs' ? 'PCE' : line.unit_of_measure ?? undefined,
        unitPrice:numeric(line.unit_price), allowanceAmount:numeric(line.discount_amount),
        lineExtensionAmount:numeric(line.prepared_net), taxAmount:numeric(line.prepared_tax), taxCategory:{ code:'S',rate } };
    });
    const toCents = amount => Math.round(amount * 100);
    const netCents = lines.reduce((sum, line) => sum + toCents(line.lineExtensionAmount), 0);
    const vatCents = lines.reduce((sum, line) => sum + toCents(line.taxAmount), 0);
    const net = netCents / 100, vat = vatCents / 100, total = (netCents + vatCents) / 100;
    const snapshot = {
      uuid,invoiceNumber:final,issueDate:clock.date,issueTime:clock.time,invoiceTypeCode:'388',invoiceSubtype:'01',
      currencyCode:invoice.currency_code,supplyDate,
      seller:{ ...unit.seller_details, address:unit.seller_details.address ?? {}, legalName:seller.name,vatNumber:seller.tax_id },
      buyer:{ ...buyer.details, address:buyer.details?.address ?? {},legalName:buyer.company_name,vatNumber:buyer.tax_id ?? undefined },
      lines,allowanceCharges:[],paymentMeans:{code:invoice.zatca_payment_means_code},
      taxTotal:{taxAmount:vat,taxSubtotals:[{taxableAmount:net,taxAmount:vat,taxCategory:{code:'S',rate:15}}]},
      monetaryTotals:{lineExtensionAmount:net,taxExclusiveAmount:net,taxInclusiveAmount:total,payableAmount:total},
    };
    for (const line of lines) {
      if (!['PCE','EA','C62','KGM','LTR','MTR'].includes(line.unitCode)) line.unitCode = undefined;
    }
    const { xml, canonical } = standardInvoiceDocument(snapshot,{counter,previousHash:unit.last_hash,supplyDate});
    const hash = createHash('sha256').update(canonical, 'utf8').digest('base64');
    await tx.query(`UPDATE invoices SET invoice_number=$1,issue_date=$2,issue_time=$3,uuid=$4,
      clearance_status='pending' WHERE id=$5 AND company_id=$6`,[final,clock.date,clock.time,uuid,invoiceId,actor.company]);
    await tx.exec('SET LOCAL ROLE authenticated');
    const { issued } = await one('SELECT public.issue_invoice($1) AS issued',[invoiceId]);
    await tx.exec('RESET ROLE');
    if (numeric(issued.total_amount) !== total || numeric(issued.taxable_amount) !== net || numeric(issued.vat_amount) !== vat) {
      throw new Error('Prepared totals differ from the accounting posting.');
    }
    const saved = await one(`INSERT INTO zatca_prepared_standard_documents
      (invoice_id,company_id,unit_id,icv,draft_number,final_number,uuid,pih,invoice_hash,snapshot,xml)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [invoiceId,actor.company,unit.id,counter,invoice.invoice_number,final,uuid,unit.last_hash,hash,snapshot,xml]);
    await tx.query('UPDATE zatca_preparation_units SET last_icv=$1,last_hash=$2 WHERE id=$3',[counter,hash,unit.id]);
    await hooks.beforeCommit?.();
    return { invoice:issued,...saved,replayed:false };
  });
}
