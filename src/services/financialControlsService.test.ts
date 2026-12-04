import { describe, expect, it, vi } from 'vitest';
import { parseOpeningCsv } from './financialControlsService';

vi.mock('../lib/supabase', () => ({ supabase: {} }));

describe('Opening balance CSV preview', () => {
  it('maps columns by header and preserves decimal strings', () => {
    expect(parseOpeningCsv('\uFEFFcredit,account_code,debit\r\n0,BANK,10000.00\r\n10000.00,CAPITAL,0')).toEqual([
      {code:'BANK',debit:'10000.00',credit:'0'},
      {code:'CAPITAL',debit:'0',credit:'10000.00'},
    ]);
  });
  it('rejects unsupported formats before sending a draft', () => {
    expect(() => parseOpeningCsv('account_code,debit,credit\nBANK,5.001,0\nCAPITAL,0,5')).toThrow('Invalid opening row');
    expect(() => parseOpeningCsv('account_code,debit,date\nBANK,5,0\nCAPITAL,0,5')).toThrow('Invalid opening CSV');
  });
});
