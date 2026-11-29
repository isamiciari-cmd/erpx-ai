import type { ZatcaInvoice, ZatcaParty, ZatcaTaxCategory } from '../../../src/domain/zatca/zatcaTypes.ts';

export interface InvoiceChainPosition {
  counter: number;
  previousHash: string;
  supplyDate: string;
}

export class MissingInvoiceFields extends Error {
  readonly fields: string[];
  constructor(fields: string[]) {
    super('Missing or invalid invoice fields: ' + fields.join(', '));
    this.fields = fields;
  }
}

function escapeXml(value: string | number) {
  const content = String(value);
  if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(content)) {
    throw new Error('An invoice field contains a character forbidden by XML 1.0.');
  }
  return content.replace(/[<>&\r]/g, char => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '\r': '&#xD;',
  })[char]!);
}

const attribute = (value: string) => escapeXml(value).replace(/["\t\n]/g, char => ({
  '"': '&quot;', '\t': '&#x9;', '\n': '&#xA;',
})[char]!);
const text = (name: string, value: string | number | undefined) =>
  value === undefined || value === '' ? '' : `<cbc:${name}>${escapeXml(value)}</cbc:${name}>`;
const aggregate = (name: string, ...content: string[]) => `<cac:${name}>${content.join('')}</cac:${name}>`;
const currency = (name: string, value: number, code: string) =>
  `<cbc:${name} currencyID="${attribute(code)}">${value.toFixed(2)}</cbc:${name}>`;

function party(value: ZatcaParty, tag: string) {
  const address = value.address;
  return aggregate(tag, aggregate('Party',
    value.identification ? aggregate('PartyIdentification',
      `<cbc:ID schemeID="${attribute(value.identification.schemeId)}">${escapeXml(value.identification.value)}</cbc:ID>`) : '',
    aggregate('PostalAddress', text('StreetName', address.streetName), text('BuildingNumber', address.buildingNumber),
      text('PlotIdentification', address.plotIdentification), text('CitySubdivisionName', address.citySubdivisionName),
      text('CityName', address.cityName), text('PostalZone', address.postalZone),
      text('CountrySubentity', address.countrySubentity),
      aggregate('Country', text('IdentificationCode', address.countryCode))),
    value.vatNumber ? aggregate('PartyTaxScheme', text('CompanyID', value.vatNumber), aggregate('TaxScheme', text('ID', 'VAT'))) : '',
    aggregate('PartyLegalEntity', text('RegistrationName', value.legalName))));
}

function category(tag: string, value: ZatcaTaxCategory, exemption = false) {
  return aggregate(tag, text('ID', value.code), text('Percent', value.code === 'O' ? undefined : value.rate),
    exemption ? text('TaxExemptionReasonCode', value.taxExemptionReasonCode) + text('TaxExemptionReason', value.taxExemptionReason) : '',
    aggregate('TaxScheme', text('ID', 'VAT')));
}

function validateParty(fields: string[], name: string, value: ZatcaParty | undefined) {
  if (!value?.legalName.trim()) fields.push(name + '.legalName');
  const a = value?.address;
  if (!a?.countryCode || !/^[A-Z]{2}$/.test(a.countryCode)) fields.push(name + '.countryCode');
  if (!a?.streetName?.trim()) fields.push(name + '.streetName');
  if (!a?.cityName?.trim()) fields.push(name + '.cityName');
  if (a?.countryCode === 'SA') {
    if (!/^\d{4}$/.test(a.buildingNumber ?? '')) fields.push(name + '.buildingNumber');
    if (a.plotIdentification !== undefined && !/^\d{4}$/.test(a.plotIdentification)) fields.push(name + '.plotIdentification');
    if (!/^\d{5}$/.test(a.postalZone ?? '')) fields.push(name + '.postalZone');
    if (!a.citySubdivisionName?.trim()) fields.push(name + '.citySubdivisionName');
  }
  if (name === 'seller' || value?.vatNumber) {
    if (!/^3\d{13}3$/.test(value?.vatNumber ?? '')) fields.push(name + '.vatNumber');
  }
  if (name === 'seller' || !value?.vatNumber) {
    if (!value?.identification?.schemeId.trim() || !value.identification.value.trim()) fields.push(name + '.identification');
  }
}

/** Serializes the frozen domestic, SAR standard-invoice document before clearance. */
export function standardInvoiceDocument(invoice: ZatcaInvoice, chain: InvoiceChainPosition) {
  if (invoice.invoiceTypeCode !== '388' || invoice.invoiceSubtype !== '01' || invoice.currencyCode !== 'SAR' ||
      invoice.originalInvoiceReference) throw new Error('Unsupported ZATCA document profile.');
  const fields: string[] = [];
  if (!invoice.invoiceNumber.trim()) fields.push('invoiceNumber');
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(invoice.uuid)) fields.push('uuid');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoice.issueDate)) fields.push('issueDate');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(chain.supplyDate)) fields.push('supplyDate');
  if (!/^\d{2}:\d{2}:\d{2}(?:Z)?$/.test(invoice.issueTime ?? '')) fields.push('issueTime');
  if (!Number.isSafeInteger(chain.counter) || chain.counter <= 0) fields.push('ICV');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(chain.previousHash) || ![44,88].includes(chain.previousHash.length)) fields.push('PIH');
  validateParty(fields, 'seller', invoice.seller);
  validateParty(fields, 'buyer', invoice.buyer);
  if (!invoice.paymentMeans?.code) fields.push('paymentMeans');
  if (!invoice.lines.length) fields.push('lines');
  invoice.lines.forEach((line, index) => {
    if (!line.unitCode?.trim()) fields.push(`lines[${index}].unitCode`);
    if (!line.itemName.trim()) fields.push(`lines[${index}].itemName`);
    if (!(line.quantity > 0) || !Number.isFinite(line.quantity)) fields.push(`lines[${index}].quantity`);
    if (line.chargeAmount) fields.push(`lines[${index}].chargeAmount (unsupported)`);
  });
  if (fields.length) throw new MissingInvoiceFields(fields);
  if (invoice.seller.address.countryCode !== 'SA' || invoice.buyer!.address.countryCode !== 'SA') {
    throw new Error('Cross-border standard invoices require a separate profile.');
  }
  const sar = (name: string, value: number) => currency(name, value, 'SAR');
  const total = invoice.monetaryTotals;
  const tax = invoice.taxTotal;
  const cents = (value: number) => {
    if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) throw new Error('Invalid monetary amount.');
    return Math.round(value * 100);
  };
  if (invoice.lines.reduce((sum, line) => sum + cents(line.lineExtensionAmount), 0) !== cents(total.lineExtensionAmount) ||
      tax.taxSubtotals.reduce((sum, item) => sum + cents(item.taxAmount), 0) !== cents(tax.taxAmount) ||
      tax.taxSubtotals.reduce((sum, item) => sum + cents(item.taxableAmount), 0) !== cents(total.taxExclusiveAmount) ||
      cents(total.lineExtensionAmount) - cents(total.allowanceTotalAmount ?? 0) + cents(total.chargeTotalAmount ?? 0) !== cents(total.taxExclusiveAmount) ||
      cents(total.taxExclusiveAmount) + cents(tax.taxAmount) !== cents(total.taxInclusiveAmount) ||
      cents(total.taxInclusiveAmount) !== cents(total.payableAmount)) throw new Error('Invoice totals do not reconcile or prepayment is unsupported.');
  const amountAdjustments = invoice.allowanceCharges.map(item => aggregate('AllowanceCharge',
    text('ChargeIndicator', String(item.chargeIndicator)), text('AllowanceChargeReasonCode', item.reasonCode),
    text('AllowanceChargeReason', item.reason), sar('Amount', item.amount), category('TaxCategory', item.taxCategory)));
  const refs = aggregate('AdditionalDocumentReference', text('ID', 'ICV'), text('UUID', chain.counter)) +
    aggregate('AdditionalDocumentReference', text('ID', 'PIH'), aggregate('Attachment',
      `<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${escapeXml(chain.previousHash)}</cbc:EmbeddedDocumentBinaryObject>`));
  // This unsigned profile has ordered namespace declarations, at most one
  // attribute per element and no extensions, QR, signature or xml:* attributes.
  const canonical =
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">' +
    text('ProfileID', 'reporting:1.0') + text('ID', invoice.invoiceNumber) + text('UUID', invoice.uuid) +
    text('IssueDate', invoice.issueDate) + text('IssueTime', invoice.issueTime) +
    '<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>' + text('DocumentCurrencyCode', 'SAR') + text('TaxCurrencyCode', 'SAR') +
    refs + party(invoice.seller, 'AccountingSupplierParty') + party(invoice.buyer!, 'AccountingCustomerParty') +
    aggregate('Delivery', text('ActualDeliveryDate', chain.supplyDate)) +
    aggregate('PaymentMeans', text('PaymentMeansCode', invoice.paymentMeans!.code)) +
    amountAdjustments.join('') + aggregate('TaxTotal', sar('TaxAmount', tax.taxAmount)) +
    aggregate('TaxTotal', sar('TaxAmount', tax.taxAmount), ...tax.taxSubtotals.map(item => aggregate('TaxSubtotal',
      sar('TaxableAmount', item.taxableAmount), sar('TaxAmount', item.taxAmount), category('TaxCategory', item.taxCategory, true)))) +
    aggregate('LegalMonetaryTotal', sar('LineExtensionAmount', total.lineExtensionAmount), sar('TaxExclusiveAmount', total.taxExclusiveAmount),
      sar('TaxInclusiveAmount', total.taxInclusiveAmount), total.allowanceTotalAmount === undefined ? '' : sar('AllowanceTotalAmount', total.allowanceTotalAmount),
      total.chargeTotalAmount === undefined ? '' : sar('ChargeTotalAmount', total.chargeTotalAmount), sar('PayableAmount', total.payableAmount)) +
    invoice.lines.map(line => aggregate('InvoiceLine', text('ID', line.lineNumber),
      `<cbc:InvoicedQuantity unitCode="${attribute(line.unitCode!)}">${line.quantity}</cbc:InvoicedQuantity>`,
      sar('LineExtensionAmount', line.lineExtensionAmount),
      line.allowanceAmount ? aggregate('AllowanceCharge', text('ChargeIndicator', 'false'),
        text('AllowanceChargeReason', 'Discount'), sar('Amount', line.allowanceAmount)) : '',
      aggregate('TaxTotal', sar('TaxAmount', line.taxAmount), sar('RoundingAmount', (cents(line.lineExtensionAmount) + cents(line.taxAmount)) / 100)),
      aggregate('Item', text('Name', line.itemName), category('ClassifiedTaxCategory', line.taxCategory)),
      aggregate('Price', `<cbc:PriceAmount currencyID="SAR">${cents(line.unitPrice) === 0 ? '0.00' : line.unitPrice}</cbc:PriceAmount>`))).join('') +
    '</Invoice>';
  return { canonical, xml: '<?xml version="1.0" encoding="UTF-8"?>\n' + canonical + '\n' };
}

export function standardInvoiceXml(invoice: ZatcaInvoice, chain: InvoiceChainPosition) {
  return standardInvoiceDocument(invoice, chain).xml;
}
