import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standardInvoiceDocument, standardInvoiceXml, MissingInvoiceFields } from '../supabase/functions/_shared/zatcaStandardXml.ts';
import { fixture, chain } from './zatca-standard-preview.mjs';

test('serializes amounts and chain references of a standard invoice deterministically', () => {
  const xml = standardInvoiceXml(fixture, chain);
  assert.equal(xml, standardInvoiceXml(structuredClone(fixture), chain));
  assert.match(xml, /<cbc:InvoiceTypeCode name="0100000">388/);
  assert.match(xml, /<cbc:ID>ICV<\/cbc:ID><cbc:UUID>1/);
  assert.ok(xml.includes(chain.previousHash));
  assert.match(xml, /<cbc:TaxExclusiveAmount currencyID="SAR">100.00/);
  assert.match(xml, /<cbc:TaxAmount currencyID="SAR">15.00/);
  assert.match(xml, /<cbc:PayableAmount currencyID="SAR">115.00/);
  assert.match(xml, /<cbc:PlotIdentification>5678<\/cbc:PlotIdentification>/);
  assert.match(xml, /<cbc:CountrySubentity>الرياض<\/cbc:CountrySubentity>/);
});

test('reports exact missing VAT and Saudi address fields', () => {
  const invoice = structuredClone(fixture);
  invoice.seller.vatNumber = '';
  invoice.buyer.address.buildingNumber = '';
  assert.throws(() => standardInvoiceXml(invoice, chain), error =>
    error instanceof MissingInvoiceFields &&
    error.fields.includes('seller.vatNumber') && error.fields.includes('buyer.buildingNumber'));
});

test('escapes XML input and rejects unreconciled totals and unsupported notes', () => {
  const invoice = structuredClone(fixture);
  invoice.buyer.legalName = 'A & <B>';
  assert.ok(standardInvoiceXml(invoice, chain).includes('A &amp; &lt;B&gt;'));
  invoice.monetaryTotals.payableAmount = 114;
  assert.throws(() => standardInvoiceXml(invoice, chain), /do not reconcile/);
  assert.throws(() => standardInvoiceXml({ ...fixture, invoiceTypeCode: '381' }, chain), /Unsupported/);
});

test('preserves text quotes and carriage returns in the canonical unsigned profile', () => {
  const invoice = structuredClone(fixture);
  invoice.buyer.legalName = 'A & "B"\rQ';
  const { xml, canonical } = standardInvoiceDocument(invoice, chain);
  assert.ok(canonical.includes('A &amp; "B"&#xD;Q'));
  assert.ok(xml.endsWith(canonical + '\n'));
  invoice.buyer.legalName = 'A\u0000B';
  assert.throws(() => standardInvoiceDocument(invoice, chain), /forbidden by XML/);
});
