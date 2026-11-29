import { supabase } from '../lib/supabase';
import type { Invoice } from './invoicesService';

export async function downloadClearedInvoiceXml(invoice: Pick<Invoice,'id' | 'invoice_number'>, stillInScope = () => true) {
  const { data, error } = await supabase.functions.invoke('zatca', {
    body: { action: 'download_cleared', invoiceId: invoice.id },
  });
  if (!stillInScope()) return;
  if (error || !data?.ok || typeof data.invoice !== 'string') throw new Error('Cleared XML is unavailable.');
  const bytes = Uint8Array.from(atob(data.invoice), character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/xml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${invoice.invoice_number.replace(/[^A-Za-z0-9_-]/g, '_')}.xml`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url),1000);
}
