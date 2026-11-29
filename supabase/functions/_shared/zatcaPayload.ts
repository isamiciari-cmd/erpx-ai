export interface PreparedInvoice {
  uuid: string | null;
  xml_content: string | null;
  invoice_hash: string | null;
  status: string;
  invoice_subtype: string;
}
export function preparedPayload(invoice: PreparedInvoice) {
  if (['draft', 'cancelled', 'void'].includes(invoice.status.toLowerCase())) throw new Error('Only an issued invoice can be submitted.');
  if (!invoice.uuid || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(invoice.uuid)) throw new Error('The invoice needs a valid UUID.');
  if (!invoice.xml_content || !invoice.invoice_hash || !/^[A-Za-z0-9+/]{43}=$/.test(invoice.invoice_hash)) throw new Error('A signed XML document and SHA-256 invoice hash from your signing service are required.');
  if (!invoice.xml_content.includes(invoice.uuid) || !/<(?:\w+:)?Signature(?:\s|>)/.test(invoice.xml_content)) throw new Error('The signed XML must include this invoice UUID and a digital signature.');
  if (!['01', '02'].includes(invoice.invoice_subtype)) throw new Error('Unsupported invoice subtype.');
  const bytes = new TextEncoder().encode(invoice.xml_content);
  if (bytes.length > 2_000_000) throw new Error('Signed XML exceeds the submission size limit.');
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return { mode: invoice.invoice_subtype === '02' ? 'reporting' : 'clearance', body: { uuid: invoice.uuid, invoiceHash: invoice.invoice_hash, invoice: btoa(binary) } };
}
export function standardClearancePayload(invoice: Pick<PreparedInvoice, 'uuid' | 'status' | 'invoice_subtype'>,
  document: { uuid: string; xml: string; invoice_hash: string }) {
  if (!['issued','sent','partial','paid','unpaid','overdue'].includes(invoice.status) ||
      invoice.invoice_subtype !== '01' || invoice.uuid !== document.uuid ||
      !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(document.uuid) ||
      !/^[A-Za-z0-9+/]{43}=$/.test(document.invoice_hash) ||
      document.xml.match(/<cbc:UUID>([^<]+)<\/cbc:UUID>/)?.[1] !== document.uuid ||
      !document.xml.includes('<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>')) {
    throw new Error('An issued standard XML snapshot matching the invoice is required.');
  }
  const bytes = new TextEncoder().encode(document.xml);
  if (bytes.length > 2_000_000) throw new Error('XML exceeds the submission size limit.');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { mode: 'clearance', body: { uuid: document.uuid, invoiceHash: document.invoice_hash, invoice: btoa(binary) } };
}
export function acceptedSubmission(mode: string, httpOk: boolean, response: Record<string, unknown>): boolean {
  const status = mode === 'reporting' ? response.reportingStatus : response.clearanceStatus;
  return httpOk && status === (mode === 'reporting' ? 'REPORTED' : 'CLEARED');
}

export function clearedInvoiceContent(response: Record<string, unknown>, uuid: string): string | null {
  const encoded = response.clearedInvoice;
  if (!acceptedSubmission('clearance', true, response) || typeof encoded !== 'string' ||
      encoded.length > 2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  try {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(encoded), char => char.charCodeAt(0)));
    if (!/<(?:[\w-]+:)?Invoice(?:\s|>)/.test(xml) ||
        xml.match(/<(?:[\w-]+:)?UUID>([^<]+)<\/(?:[\w-]+:)?UUID>/)?.[1] !== uuid) return null;
    return encoded;
  } catch { return null; }
}

export function submissionOutcome(mode: string, httpStatus: number, response: Record<string, unknown> | null, uuid: string) {
  if (!response || httpStatus >= 500) return 'unknown';
  const acknowledged = acceptedSubmission(mode, httpStatus >= 200 && httpStatus < 300, response);
  if (!acknowledged) return 'rejected';
  return mode === 'reporting' || clearedInvoiceContent(response, uuid) ? 'accepted' : 'unknown';
}
