import { supabase } from '../lib/supabase';

export interface FinancialPeriod {
  id: string;
  starts_on: string;
  ends_on: string;
  locked: boolean;
}

export async function listFinancialPeriods(company: string): Promise<FinancialPeriod[]> {
  const { data, error } = await supabase.from('financial_periods')
    .select('id,starts_on,ends_on,locked').eq('company_id', company).order('starts_on', {ascending:false});
  if (error) throw error;
  return data ?? [];
}

export async function setFinancialPeriod(company: string, start: string, end: string, locked: boolean, reason: string) {
  const { error } = await supabase.rpc('set_financial_period', {
    p_company:company,p_start:start,p_end:end,p_locked:locked,p_reason:reason,
  });
  if (error) throw error;
}

export interface ReceivableAge {
  invoice_id: string;
  invoice_number: string;
  customer_id: string;
  due_date: string | null;
  currency_code: string;
  outstanding: number;
  overdue_days: number;
}

export interface ReceivableControl { ledger:number; subledger:number; difference:number }

export async function previewReceivableControl(company:string,date:string): Promise<ReceivableControl> {
  const {data,error}=await supabase.rpc('preview_receivable_control',{p_company:company,p_as_of:date});
  if (error) throw error;
  return data;
}

export async function previewFinancialClose(company:string,period:string): Promise<{
  locked:boolean;pending:number;imbalanced:number;receivables:ReceivableControl|null;
}> {
  const {data,error}=await supabase.rpc('preview_financial_close',{p_company:company,p_period:period});
  if (error) throw error;
  return data;
}

export async function listReceivableAging(company: string, date: string): Promise<ReceivableAge[]> {
  const rows: ReceivableAge[] = [];
  for (let start=0;;start+=500) {
    const { data, error } = await supabase.rpc('receivable_aging', {p_company:company,p_as_of:date}).range(start,start+499);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
}

export type OpeningRow = {code:string;debit:string;credit:string};

export function parseOpeningCsv(text: string): OpeningRow[] {
  const [header,...lines] = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  const columns = header.split(',').map(value=>value.trim().toLowerCase());
  const mapping = ['account_code','debit','credit'].map(value=>columns.indexOf(value));
  if (columns.length!==3 || mapping.includes(-1) || lines.length<2 || lines.length>200) throw new Error('Invalid opening CSV.');
  return lines.map(line=>{
    const values=line.split(',').map(value=>value.trim());
    const [code,debit,credit]=mapping.map(index=>values[index]);
    if (values.length!==3 || !/^[\w.-]{1,50}$/.test(code) ||
      ![debit,credit].every(value=>/^\d{1,12}(\.\d{1,2})?$/.test(value))) throw new Error('Invalid opening row.');
    return {code,debit,credit};
  });
}

export async function prepareOpeningJournal(company: string, date: string, request: string,
  lines: {account_id:string;debit:string;credit:string}[]) {
  const { error }=await supabase.rpc('prepare_opening_journal',{
    p_company:company,p_date:date,p_request:request,p_lines:lines,
  });
  if (error) throw error;
}
