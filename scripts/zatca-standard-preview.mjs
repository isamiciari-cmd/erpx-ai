import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { standardInvoiceXml } from '../supabase/functions/_shared/zatcaStandardXml.ts';

const address = { streetName: 'شارع اختباري', buildingNumber: '1234', plotIdentification: '5678',
  citySubdivisionName: 'حي اختباري', cityName: 'الرياض', postalZone: '12345', countrySubentity: 'الرياض', countryCode: 'SA' };
const category = { code: 'S', rate: 15 };
export const fixture = {
  uuid: '11111111-1111-4111-8111-111111111111',
  invoiceNumber: 'QA-STD-001', issueDate: '2026-11-26', issueTime: '12:00:00',
  invoiceTypeCode: '388', invoiceSubtype: '01', currencyCode: 'SAR',
  seller: { legalName: 'البائع التجريبي', vatNumber: '300000000000003',
    identification: { schemeId: 'CRN', value: '1010000000' }, address },
  buyer: { legalName: 'المشتري التجريبي', vatNumber: '300000000000013', address },
  lines: [{ id: '1', lineNumber: 1, itemName: 'صنف تجريبي', quantity: 1, unitCode: 'PCE',
    unitPrice: 100, taxableAmount: 100, lineExtensionAmount: 100, taxAmount: 15, taxCategory: category }],
  taxTotal: { taxAmount: 15, taxSubtotals: [{ taxableAmount: 100, taxAmount: 15, taxCategory: category }] },
  allowanceCharges: [],
  monetaryTotals: { lineExtensionAmount: 100, taxExclusiveAmount: 100, taxInclusiveAmount: 115, payableAmount: 115 },
  paymentMeans: { code: '30' },
};
export const chain = {
  counter: 1,
  previousHash: Buffer.from('5feceb66ffc86f38d952786c6d696c79c2dbc239dd4e91b46729d73a27fb57e9').toString('base64'),
  supplyDate: fixture.issueDate,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = new URL('../.tmp/zatca-standard/', import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL('standard.xml', directory), standardInvoiceXml(fixture, chain));
  const { seller, buyer, monetaryTotals: totals, taxTotal, lines } = fixture;
  await writeFile(new URL('preview.html', directory), `<!doctype html>
<html dir="rtl" lang="ar"><meta charset="utf-8"><title>${fixture.invoiceNumber}</title>
<style>@page{size:A4;margin:18mm}body{font-family:Arial,sans-serif;margin:2em;color:#162135}table{width:100%;border-collapse:collapse}th,td{padding:.7em;border:1px solid #aab3c0}aside{padding:1em;background:#fff0c1}</style>
<aside>معاينة ببيانات اصطناعية — غير مخلّصة</aside><h1>فاتورة ضريبية قياسية</h1>
<p><bdi>${fixture.invoiceNumber} · ${fixture.issueDate}</bdi></p>
<p>البائع: ${seller.legalName} · <bdi>${seller.vatNumber}</bdi></p>
<p>المشتري: ${buyer.legalName} · <bdi>${buyer.vatNumber}</bdi></p>
<table><thead><tr><th>الصنف</th><th>الكمية</th><th>قبل الضريبة</th><th>الضريبة</th></tr></thead>
<tbody>${lines.map(line => `<tr><td>${line.itemName}</td><td>${line.quantity}</td><td>${line.lineExtensionAmount.toFixed(2)}</td><td>${line.taxAmount.toFixed(2)}</td></tr>`).join('')}</tbody></table>
<p>قبل الضريبة <bdi>${totals.taxExclusiveAmount.toFixed(2)} SAR</bdi></p>
<p>ضريبة القيمة المضافة <bdi>${taxTotal.taxAmount.toFixed(2)} SAR</bdi></p>
<p><strong>الإجمالي <bdi>${totals.taxInclusiveAmount.toFixed(2)} SAR</bdi></strong></p></html>`);
  console.log('.tmp/zatca-standard/standard.xml and preview.html');
}
