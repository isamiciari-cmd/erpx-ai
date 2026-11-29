import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadClearedInvoiceXml } from './zatcaClearanceService';
import { supabase } from '../lib/supabase';

vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
const invoice = { id:'invoice-id', invoice_number:'INV-Z-1' };

describe('cleared XML download', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('downloads exactly the authorized authority archive bytes', async () => {
    vi.useFakeTimers();
    const xml = '<?xml version="1.0"?><Invoice>فاتورة</Invoice>';
    const bytes = new TextEncoder().encode(xml);
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data:{ok:true,invoice:btoa(String.fromCharCode(...bytes))},error:null,
    });
    const url = vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:synthetic');
    vi.spyOn(URL,'revokeObjectURL').mockImplementation(() => {});
    const anchor = { click:vi.fn(),href:'',download:'' };
    vi.stubGlobal('document',{ createElement:() => anchor });
    vi.stubGlobal('window',{ setTimeout });
    await downloadClearedInvoiceXml(invoice);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('zatca',{body:{action:'download_cleared',invoiceId:invoice.id}});
    expect(await (url.mock.calls[0][0] as Blob).text()).toBe(xml);
    expect(anchor.download).toBe('INV-Z-1.xml');
    expect(anchor.click).toHaveBeenCalledOnce();
    vi.runOnlyPendingTimers();
  });

  it('does not create a download for a denied clearance or changed company scope', async () => {
    const url = vi.spyOn(URL,'createObjectURL');
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({data:{ok:false},error:null});
    await expect(downloadClearedInvoiceXml(invoice)).rejects.toThrow('Cleared XML is unavailable');
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({data:{ok:true,invoice:'QQ=='},error:null});
    await downloadClearedInvoiceXml(invoice,() => false);
    expect(url).not.toHaveBeenCalled();
  });
});
