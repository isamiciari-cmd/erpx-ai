import { supabase, isDemoMode } from '../lib/supabase';
import { isBusinessDate, toMinorUnits } from './businessRules';
import type { BusinessRecord } from './businessRecordsService';

export interface FinancialMapping {
  mapping_key: string;
  account_id: string;
}
export interface WorkflowAccount {
  id: string;
  account_code: string;
  account_name: string;
  account_type: string;
  is_active: boolean;
  is_posting: boolean;
}
export interface WorkflowSupplier {
  id: string;
  company_name: string;
  supplier_code: string;
}
export interface SupplierBillLine {
  product_id: string;
  warehouse_id: string;
  quantity: string | number;
  unit_cost: string | number;
  vat_rate: string | number;
}
export interface SupplierBill {
  id: string;
  company_id: string;
  branch_id: string | null;
  supplier_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  status: string;
  version: number;
  net_amount: number;
  vat_amount: number;
  total_amount: number;
  currency_code: string;
  created_by: string;
  approved_by: string | null;
  journal_id: string | null;
  lines: SupplierBillLine[];
}
export interface BankAccount {
  id: string;
  company_id: string;
  branch_id: string | null;
  name: string;
  account_id: string;
  currency_code: string;
  is_active: boolean;
}
export interface BankStatement {
  id: string;
  bank_account_id: string;
  starts_on: string;
  ends_on: string;
  opening_balance: number;
  closing_balance: number;
  status: string;
}
export interface BankStatementLine {
  id: string;
  statement_id: string;
  booked_on: string;
  external_id: string;
  description: string;
  amount: number;
  matched_amount: number;
}
export interface BankJournalLine {
  id: string;
  journal_entry_id: string;
  entry_date: string;
  entry_number: string;
  account_id: string;
  amount: number;
  matched_amount: number;
}
export interface FinancialYearClose {
  id: string;
  starts_on: string;
  ends_on: string;
  status: string;
  version: number;
  created_by?: string;
  approved_by?: string | null;
  journal_id: string | null;
}
export interface FinancialPolicy {
  currency_code: string;
  inventory_system: 'perpetual';
  recoverable_input_vat: boolean;
  aging_buckets: number[];
  status?: string;
}
export interface FinancialCustomer {
  id: string;
  company_name: string;
  customer_code: string;
}
export interface ReceivableInvoice {
  id: string;
  customer_id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  currency_code: string;
  amount_due: number;
  status: string;
}
export interface CustomerReceipt {
  id: string;
  customer_id: string;
  amount: number;
  remaining_advance: number;
  receipt_date: string;
  reference: string;
  journal_id: string;
}
export interface FinancialWorkspace {
  opening_records: BusinessRecord[];
  opening_items: FinancialOpeningItem[];
  mappings: FinancialMapping[];
  accounts: WorkflowAccount[];
  suppliers: WorkflowSupplier[];
  customers: FinancialCustomer[];
  receivable_invoices: ReceivableInvoice[];
  customer_receipts: CustomerReceipt[];
  products: { id: string; product_name: string; sku: string; cost_price: number }[];
  warehouses: { id: string; name: string; branch_id: string | null }[];
  bills: SupplierBill[];
  bank_accounts: BankAccount[];
  statements: BankStatement[];
  statement_lines: BankStatementLine[];
  bank_journal_lines: BankJournalLine[];
  closes: FinancialYearClose[];
  policy: FinancialPolicy | null;
}
export interface PayableAge {
  bill_id: string;
  invoice_number: string;
  supplier_id: string;
  due_date: string;
  outstanding: number;
  overdue_days: number;
}
export interface SupplierStatement {
  entries: {
    date: string;
    reference: string;
    kind: string;
    debit: number;
    credit: number;
    balance: number;
    document_id: string;
  }[];
  balance: number;
}
export interface FinancialControl {
  ledger: number | null;
  subledger: number | null;
  difference: number | null;
  ready: boolean;
}
export type FinancialReconciliation = Record<
  'AR' | 'AP' | 'inventory' | 'bank',
  FinancialControl
> & { currency_code?: string; as_of?: string };
export interface ReceivableAge {
  invoice_id: string;
  invoice_number: string;
  customer_id: string;
  due_date: string;
  currency_code: string;
  outstanding: number;
  overdue_days: number;
  bucket: string;
}
export interface CustomerStatement {
  entries: {
    date: string;
    reference: string;
    kind: string;
    document_id: string;
    debit: number;
    credit: number;
    balance: number;
  }[];
  balance: number;
  unapplied_advances: number;
}
export type BankImportRow = {
  external_id: string;
  booked_on: string;
  description: string;
  amount: string;
};
export interface FinancialOpeningSchedule {
  kind: 'customer' | 'supplier' | 'inventory';
  entity_id: string;
  amount: string;
  reference: string;
  due_date?: string;
  warehouse_id?: string;
  quantity?: string;
  unit_cost?: string;
}
export interface FinancialOpeningItem {
  id: string;
  record_id: string;
  kind: FinancialOpeningSchedule['kind'];
  entity_id: string;
  warehouse_id: string | null;
  quantity: number | null;
  unit_cost: number | null;
  amount: number;
  due_date: string | null;
  reference: string;
  status: string;
  record_date: string;
  outstanding: number;
}
export interface FinancialOpeningAge {
  item_id: string;
  reference: string;
  kind: FinancialOpeningSchedule['kind'];
  entity_id: string;
  due_date: string;
  outstanding: number;
  overdue_days: number;
}

export class FinancialWorkflowError extends Error {
  constructor(readonly code: string) {
    super('Financial workflow request was not completed.');
  }
}
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export async function financialRpc<T>(
  name: string,
  company: string,
  values: Record<string, unknown> = {},
): Promise<T> {
  if (isDemoMode || !uuid.test(company)) throw new FinancialWorkflowError('company');
  let result;
  try {
    result = await supabase.rpc(name, { ...values, p_company: company });
  } catch {
    throw new FinancialWorkflowError('network');
  }
  const { data, error } = result;
  if (error) throw new FinancialWorkflowError(error.code || 'request');
  if (data == null) throw new FinancialWorkflowError('response');
  return data as T;
}
export async function readFinancialWorkspace(company: string): Promise<FinancialWorkspace> {
  const result = await financialRpc<
    Omit<FinancialWorkspace, 'policy'> & {
      policy: FinancialPolicy | { policy: FinancialPolicy; review_status: string } | null;
    }
  >('financial_workspace', company);
  if (
    !result ||
    ![
      'mappings',
      'accounts',
      'suppliers',
      'products',
      'warehouses',
      'bills',
      'bank_accounts',
      'statements',
      'statement_lines',
      'closes',
    ].every((key) => Array.isArray(result[key as keyof FinancialWorkspace]))
  )
    throw new FinancialWorkflowError('response');
  const policy =
    result.policy && 'policy' in result.policy
      ? { ...result.policy.policy, status: result.policy.review_status }
      : result.policy;
  return {
    ...result,
    bank_journal_lines: result.bank_journal_lines || [],
    customers: result.customers || [],
    customer_receipts: result.customer_receipts || [],
    receivable_invoices: result.receivable_invoices || [],
    opening_records: result.opening_records || [],
    opening_items: result.opening_items || [],
    policy: policy || null,
  };
}
export const configureFinancialMapping = (
  company: string,
  key: string,
  account: string,
  reason: string,
) =>
  financialRpc('configure_financial_mapping', company, {
    p_key: key,
    p_account: account,
    p_reason: reason,
  });
export const configureFinancialPolicy = (
  company: string,
  policy: FinancialPolicy,
  reason: string,
) =>
  financialRpc('configure_financial_policy', company, {
    p_policy: {
      currency_code: policy.currency_code,
      inventory_system: policy.inventory_system,
      recoverable_input_vat: policy.recoverable_input_vat,
      aging_buckets: policy.aging_buckets,
    },
    p_reason: reason,
  });
export const saveSupplierBill = (
  company: string,
  document: Pick<
    SupplierBill,
    'branch_id' | 'supplier_id' | 'invoice_number' | 'invoice_date' | 'due_date' | 'lines'
  >,
  existing?: SupplierBill,
) =>
  financialRpc<SupplierBill>('save_supplier_bill', company, {
    p_id: existing?.id ?? null,
    p_expected_version: existing?.version ?? null,
    p_document: document,
  });
export const transitionSupplierBill = (
  company: string,
  bill: SupplierBill,
  target: string,
  request: string,
) =>
  financialRpc<SupplierBill>('transition_supplier_bill', company, {
    p_bill: bill.id,
    p_expected_version: bill.version,
    p_target: target,
    p_request: request,
  });
export function validateSupplierAllocations(
  amount: string,
  allocations: { bill_id: string; amount: string }[],
) {
  if (
    !/^\d{1,12}(\.\d{1,2})?$/.test(amount) ||
    toMinorUnits(amount) <= 0 ||
    !allocations.length ||
    allocations.length > 200 ||
    new Set(allocations.map((row) => row.bill_id)).size !== allocations.length ||
    allocations.some(
      (row) =>
        !uuid.test(row.bill_id) ||
        !/^\d{1,12}(\.\d{1,2})?$/.test(row.amount) ||
        toMinorUnits(row.amount) <= 0,
    ) ||
    allocations.reduce((sum, row) => sum + toMinorUnits(row.amount), 0) !== toMinorUnits(amount)
  )
    throw new FinancialWorkflowError('allocations');
}
export const recordSupplierPayment = (
  company: string,
  supplier: string,
  bank: string,
  amount: string,
  date: string,
  allocations: { bill_id: string; amount: string }[],
  reference: string,
  request: string,
) => {
  validateSupplierAllocations(amount, allocations);
  return financialRpc('record_supplier_payment', company, {
    p_supplier: supplier,
    p_bank_account: bank,
    p_amount: amount,
    p_date: date,
    p_allocations: allocations,
    p_reference: reference,
    p_request: request,
  });
};
async function allAgingRows<T>(
  name: string,
  company: string,
  args: Record<string, unknown>,
): Promise<T[]> {
  if (isDemoMode || !uuid.test(company)) throw new FinancialWorkflowError('company');
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase
      .rpc(name, { ...args, p_company: company })
      .range(offset, offset + 499);
    if (error) throw new FinancialWorkflowError(error.code || 'request');
    if (!Array.isArray(data)) throw new FinancialWorkflowError('response');
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
export const listPayableAging = (company: string, asOf: string, supplier?: string) =>
  allAgingRows<PayableAge>('payable_aging', company, {
    p_as_of: asOf,
    p_supplier: supplier || null,
  });
export const readSupplierStatement = (company: string, supplier: string, asOf: string) =>
  financialRpc<SupplierStatement>('supplier_statement', company, {
    p_supplier: supplier,
    p_as_of: asOf,
  });
export const saveBankAccount = (
  company: string,
  values: { id?: string; branch: string | null; name: string; account: string; currency: string },
) =>
  financialRpc<BankAccount>('save_bank_account', company, {
    p_id: values.id || null,
    p_branch: values.branch,
    p_name: values.name,
    p_account: values.account,
    p_currency: values.currency,
  });
export const importBankStatement = (
  company: string,
  bank: string,
  start: string,
  end: string,
  opening: string,
  closing: string,
  rows: BankImportRow[],
  request: string,
) =>
  financialRpc<BankStatement>('import_bank_statement', company, {
    p_bank_account: bank,
    p_start: start,
    p_end: end,
    p_opening: opening,
    p_closing: closing,
    p_rows: rows,
    p_request: request,
  });
export const matchBankStatementLine = (
  company: string,
  line: string,
  allocations: { journal_line_id: string; amount: string }[],
  request: string,
) =>
  financialRpc('match_bank_statement_line', company, {
    p_line: line,
    p_allocations: allocations,
    p_request: request,
  });
export const unmatchBankStatementLine = (company: string, line: string, reason: string) =>
  financialRpc('unmatch_bank_statement_line', company, { p_line: line, p_reason: reason });
export const postBankFee = (company: string, line: string, request: string) =>
  financialRpc('post_bank_fee', company, { p_line: line, p_request: request });
export const approveBankReconciliation = (company: string, statement: string, reason: string) =>
  financialRpc('approve_bank_reconciliation', company, {
    p_statement: statement,
    p_reason: reason,
  });
export async function readFinancialReconciliation(
  company: string,
  asOf: string,
): Promise<FinancialReconciliation> {
  const result = await financialRpc<FinancialReconciliation>(
    'read_financial_reconciliation',
    company,
    { p_as_of: asOf },
  );
  if (
    !['AR', 'AP', 'inventory', 'bank'].every((key) => {
      const value = result[key as 'AR' | 'AP' | 'inventory' | 'bank'];
      return (
        value &&
        typeof value.ready === 'boolean' &&
        ['ledger', 'subledger', 'difference'].every((field) => {
          const amount = value[field as 'ledger' | 'subledger' | 'difference'];
          return amount === null || (typeof amount === 'number' && Number.isFinite(amount));
        })
      );
    })
  )
    throw new FinancialWorkflowError('response');
  return result;
}
export const approveOpeningJournal = (company: string, record: BusinessRecord, reason: string) =>
  financialRpc<BusinessRecord>('approve_opening_journal', company, {
    p_record: record.id,
    p_expected_version: record.version,
    p_reason: reason,
  });
export const prepareFinancialOpening = (
  company: string,
  date: string,
  request: string,
  lines: { account_id: string; debit: string; credit: string }[],
  schedules: FinancialOpeningSchedule[],
) =>
  financialRpc<BusinessRecord>('prepare_financial_opening', company, {
    p_date: date,
    p_request: request,
    p_lines: lines,
    p_schedules: schedules,
  });
export const settleFinancialOpening = (
  company: string,
  item: string,
  bank: string,
  amount: string,
  date: string,
  reference: string,
  request: string,
) =>
  financialRpc('settle_financial_opening', company, {
    p_item: item,
    p_bank_account: bank,
    p_amount: amount,
    p_date: date,
    p_reference: reference,
    p_request: request,
  });
export const listOpeningBalanceAging = (
  company: string,
  asOf: string,
  kind?: string,
  entity?: string,
) =>
  allAgingRows<FinancialOpeningAge>('opening_balance_aging', company, {
    p_as_of: asOf,
    p_kind: kind || null,
    p_entity: entity || null,
  });
export const postOpeningJournal = (company: string, record: BusinessRecord, request: string) =>
  financialRpc<BusinessRecord>('post_opening_journal', company, {
    p_record: record.id,
    p_expected_version: record.version,
    p_request: request,
  });
export const prepareFinancialYearClose = (
  company: string,
  start: string,
  end: string,
  request: string,
) =>
  financialRpc<FinancialYearClose>('prepare_financial_year_close', company, {
    p_start: start,
    p_end: end,
    p_request: request,
  });
export const approveFinancialYearClose = (
  company: string,
  close: FinancialYearClose,
  reason: string,
) =>
  financialRpc<FinancialYearClose>('approve_financial_year_close', company, {
    p_close: close.id,
    p_version: close.version,
    p_reason: reason,
  });
export const postFinancialYearClose = (
  company: string,
  close: FinancialYearClose,
  request: string,
) =>
  financialRpc<FinancialYearClose>('post_financial_year_close', company, {
    p_close: close.id,
    p_version: close.version,
    p_request: request,
  });
export const previewFinancialYearClose = (company: string, close: string) =>
  financialRpc<{
    pending: number;
    imbalanced: number;
    reconciliation: FinancialReconciliation;
    period_result: number;
    status: string;
    unchanged_since_review: boolean;
    accountant_approval: string;
    policy_review_status: string;
  }>('preview_financial_year_close', company, { p_close: close });
export function validateCustomerAllocations(
  amount: string,
  allocations: { invoice_id: string; amount: string }[],
) {
  if (
    !/^\d{1,12}(\.\d{1,2})?$/.test(amount) ||
    toMinorUnits(amount) <= 0 ||
    allocations.length > 200 ||
    new Set(allocations.map((row) => row.invoice_id)).size !== allocations.length ||
    allocations.some(
      (row) =>
        !uuid.test(row.invoice_id) ||
        !/^\d{1,12}(\.\d{1,2})?$/.test(row.amount) ||
        toMinorUnits(row.amount) <= 0,
    ) ||
    allocations.reduce((sum, row) => sum + toMinorUnits(row.amount), 0) > toMinorUnits(amount)
  )
    throw new FinancialWorkflowError('allocations');
}
export const recordCustomerReceipt = (
  company: string,
  customer: string,
  bank: string,
  amount: string,
  date: string,
  allocations: { invoice_id: string; amount: string }[],
  reference: string,
  request: string,
) => {
  validateCustomerAllocations(amount, allocations);
  return financialRpc<CustomerReceipt>('record_customer_receipt', company, {
    p_customer: customer,
    p_bank_account: bank,
    p_amount: amount,
    p_date: date,
    p_allocations: allocations,
    p_reference: reference,
    p_request: request,
  });
};
export const listFinancialReceivableAging = (company: string, asOf: string, customer?: string) =>
  allAgingRows<ReceivableAge>('financial_receivable_aging', company, {
    p_as_of: asOf,
    p_customer: customer || null,
  });
export const readCustomerStatement = (company: string, customer: string, asOf: string) =>
  financialRpc<CustomerStatement>('customer_statement', company, {
    p_customer: customer,
    p_as_of: asOf,
  });
export const applyCustomerAdvance = (
  company: string,
  receipt: string,
  date: string,
  allocations: { invoice_id: string; amount: string }[],
  reference: string,
  request: string,
) =>
  financialRpc('apply_customer_advance', company, {
    p_receipt: receipt,
    p_date: date,
    p_allocations: allocations,
    p_reference: reference,
    p_request: request,
  });

/** CSV import parser, including quoted descriptions/commas. Amounts stay decimal strings. */
export function parseBankStatementCsv(text: string): BankImportRow[] {
  if (text.length > 500000) throw new FinancialWorkflowError('csv');
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let index = 0; index <= input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        value += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else if (char === undefined) throw new FinancialWorkflowError('csv');
      else value += char;
    } else if (char === '"' && !value && !closed) quoted = true;
    else if (char === ',' || char === '\n' || char === undefined) {
      row.push(value.trim());
      value = '';
      closed = false;
      if (char !== ',') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (closed || char === '"') throw new FinancialWorkflowError('csv');
    else value += char;
  }
  const header = rows.shift()?.map((value) => value.toLowerCase()) || [];
  const columns = ['external_id', 'booked_on', 'description', 'amount'].map((key) =>
    header.indexOf(key),
  );
  if (
    header.length !== 4 ||
    columns.some((index) => index < 0) ||
    !rows.length ||
    rows.length > 1000
  )
    throw new FinancialWorkflowError('csv');
  const result = rows.map((row) => {
    const [external_id, booked_on, description, amount] = columns.map((index) => row[index]);
    if (
      row.length !== 4 ||
      !external_id ||
      external_id.length > 120 ||
      !isBusinessDate(booked_on) ||
      !description ||
      description.length > 500 ||
      !/^-?\d{1,12}(\.\d{1,2})?$/.test(amount) ||
      toMinorUnits(amount) === 0
    )
      throw new FinancialWorkflowError('csv');
    return { external_id, booked_on, description, amount };
  });
  if (new Set(result.map((row) => row.external_id)).size !== result.length)
    throw new FinancialWorkflowError('csv');
  return result;
}
