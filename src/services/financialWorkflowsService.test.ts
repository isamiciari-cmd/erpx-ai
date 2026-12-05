import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), demo: false }));
vi.mock('../lib/supabase', () => ({
  supabase: { rpc: mocks.rpc },
  get isDemoMode() {
    return mocks.demo;
  },
}));
import {
  financialRpc,
  readFinancialWorkspace,
  saveSupplierBill,
  transitionSupplierBill,
  recordSupplierPayment,
  validateSupplierAllocations,
  validateCustomerAllocations,
  listPayableAging,
  readFinancialReconciliation,
  parseBankStatementCsv,
  importBankStatement,
  matchBankStatementLine,
  approveOpeningJournal,
  postFinancialYearClose,
  FinancialWorkflowError,
  configureFinancialPolicy,
  recordCustomerReceipt,
  applyCustomerAdvance,
  readCustomerStatement,
  prepareFinancialOpening,
  settleFinancialOpening,
  previewFinancialYearClose,
} from './financialWorkflowsService';
import type { SupplierBill, FinancialYearClose } from './financialWorkflowsService';
import type { BusinessRecord } from './businessRecordsService';
const company = '11111111-1111-4111-8111-111111111111',
  item = '22222222-2222-4222-8222-222222222222',
  other = '33333333-3333-4333-8333-333333333333';
const snapshot = () => ({
  mappings: [],
  accounts: [],
  suppliers: [],
  products: [],
  warehouses: [],
  bills: [],
  bank_accounts: [],
  statements: [],
  statement_lines: [],
  closes: [],
  policy: null,
});
beforeEach(() => {
  mocks.demo = false;
  mocks.rpc.mockReset();
  mocks.rpc.mockResolvedValue({ data: {}, error: null });
});
describe('Native financial workflow transport', () => {
  it('keeps opening schedules distinct from invoices and sends server closing preview intent', async () => {
    const lines = [{ account_id: item, debit: '100', credit: '0' }, { account_id: other, debit: '0', credit: '100' }];
    const schedules = [{ kind: 'customer' as const, entity_id: item, amount: '100', reference: 'OPEN-AR', due_date: '2026-01-31' }];
    await prepareFinancialOpening(company, '2026-01-01', other, lines, schedules);
    expect(mocks.rpc).toHaveBeenLastCalledWith('prepare_financial_opening', { p_company: company, p_date: '2026-01-01', p_request: other, p_lines: lines, p_schedules: schedules });
    await settleFinancialOpening(company, item, other, '40.00', '2026-01-02', 'BANK-OPEN-40', company);
    expect(mocks.rpc).toHaveBeenLastCalledWith('settle_financial_opening', { p_company: company, p_item: item, p_bank_account: other, p_amount: '40.00', p_date: '2026-01-02', p_reference: 'BANK-OPEN-40', p_request: company });
    await previewFinancialYearClose(company, item);
    expect(mocks.rpc).toHaveBeenLastCalledWith('preview_financial_year_close', { p_company: company, p_close: item });
    expect(mocks.rpc.mock.calls.some(([name]) => name === 'save_invoice_draft')).toBe(false);
  });
  it('sends only reviewed policy fields, never display approval metadata', async () => {
    await configureFinancialPolicy(
      company,
      {
        currency_code: 'SAR',
        inventory_system: 'perpetual',
        recoverable_input_vat: true,
        aging_buckets: [15, 45, 90],
        status: 'pending_accountant_review',
      },
      'Review',
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith('configure_financial_policy', {
      p_company: company,
      p_policy: {
        currency_code: 'SAR',
        inventory_system: 'perpetual',
        recoverable_input_vat: true,
        aging_buckets: [15, 45, 90],
      },
      p_reason: 'Review',
    });
  });
  it('preserves multi-invoice receipt and advance intent without recording a second bank receipt', async () => {
    const allocations = [
      { invoice_id: item, amount: '0.10' },
      { invoice_id: other, amount: '0.20' },
    ];
    await recordCustomerReceipt(
      company,
      item,
      other,
      '1.00',
      '2026-01-01',
      allocations,
      'LOCAL',
      company,
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith('record_customer_receipt', {
      p_company: company,
      p_customer: item,
      p_bank_account: other,
      p_amount: '1.00',
      p_date: '2026-01-01',
      p_allocations: allocations,
      p_reference: 'LOCAL',
      p_request: company,
    });
    await applyCustomerAdvance(company, other, '2026-01-02', allocations, 'LOCAL-APPLY', item);
    expect(mocks.rpc).toHaveBeenLastCalledWith('apply_customer_advance', {
      p_company: company,
      p_receipt: other,
      p_date: '2026-01-02',
      p_allocations: allocations,
      p_reference: 'LOCAL-APPLY',
      p_request: item,
    });
    expect(mocks.rpc.mock.lastCall?.[1]).not.toHaveProperty('p_bank_account');
    await readCustomerStatement(company, item, '2026-01-02');
    expect(mocks.rpc).toHaveBeenLastCalledWith('customer_statement', {
      p_company: company,
      p_customer: item,
      p_as_of: '2026-01-02',
    });
  });
  it('pins the verified company and refuses missing identity/demo writes', async () => {
    await financialRpc('financial_workspace', company, { p_company: other });
    expect(mocks.rpc).toHaveBeenCalledWith('financial_workspace', { p_company: company });
    mocks.rpc.mockClear();
    await expect(financialRpc('financial_workspace', '')).rejects.toMatchObject({
      code: 'company',
    });
    mocks.demo = true;
    await expect(financialRpc('financial_workspace', company)).rejects.toMatchObject({
      code: 'company',
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('normalizes policy metadata without inventing accountant approval', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        ...snapshot(),
        policy: {
          policy: {
            currency_code: 'SAR',
            inventory_system: 'perpetual',
            recoverable_input_vat: true,
            aging_buckets: [30, 60, 90],
          },
          review_status: 'pending_accountant_review',
        },
      },
      error: null,
    });
    const result = await readFinancialWorkspace(company);
    expect(result.policy).toMatchObject({
      currency_code: 'SAR',
      status: 'pending_accountant_review',
    });
    expect(result.bank_journal_lines).toEqual([]);
    mocks.rpc.mockResolvedValue({ data: { bills: [] }, error: null });
    await expect(readFinancialWorkspace(company)).rejects.toMatchObject({ code: 'response' });
  });
  it('preserves supplier versions and posting intent identifiers exactly', async () => {
    const bill = { id: item, version: 7 } as SupplierBill;
    const document = {
      supplier_id: other,
      branch_id: null,
      invoice_number: 'LOCAL-001',
      invoice_date: '2026-01-01',
      due_date: '2026-01-31',
      lines: [
        {
          product_id: item,
          warehouse_id: other,
          quantity: '2',
          unit_cost: '1000.00',
          vat_rate: '15',
        },
      ],
    };
    await saveSupplierBill(company, document, bill);
    expect(mocks.rpc).toHaveBeenLastCalledWith('save_supplier_bill', {
      p_company: company,
      p_id: item,
      p_expected_version: 7,
      p_document: document,
    });
    await transitionSupplierBill(company, bill, 'posted', other);
    await transitionSupplierBill(company, bill, 'posted', other);
    expect(mocks.rpc).toHaveBeenLastCalledWith('transition_supplier_bill', {
      p_company: company,
      p_bill: item,
      p_expected_version: 7,
      p_target: 'posted',
      p_request: other,
    });
  });
  it('sends decimal allocation values rather than calculated journals', async () => {
    await recordSupplierPayment(
      company,
      item,
      other,
      '0.30',
      '2026-01-01',
      [
        { bill_id: item, amount: '0.10' },
        { bill_id: other, amount: '0.20' },
      ],
      'LOCAL',
      company,
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'record_supplier_payment',
      expect.objectContaining({
        p_company: company,
        p_amount: '0.30',
        p_allocations: [
          { bill_id: item, amount: '0.10' },
          { bill_id: other, amount: '0.20' },
        ],
        p_request: company,
      }),
    );
    expect(mocks.rpc.mock.calls[0][1]).not.toHaveProperty('journal');
  });
  it('loads all aging pages without treating the first server page as the total', async () => {
    const range = vi
      .fn()
      .mockResolvedValueOnce({
        data: Array.from({ length: 500 }, () => ({ bill_id: item })),
        error: null,
      })
      .mockResolvedValueOnce({ data: [{ bill_id: other }], error: null });
    mocks.rpc.mockReturnValue({ range });
    expect(await listPayableAging(company, '2026-01-01', item)).toHaveLength(501);
    expect(range.mock.calls).toEqual([
      [0, 499],
      [500, 999],
    ]);
    expect(mocks.rpc).toHaveBeenCalledWith('payable_aging', {
      p_company: company,
      p_as_of: '2026-01-01',
      p_supplier: item,
    });
  });
  it('keeps unavailable reconciliation balances null and rejects malformed controls', async () => {
    const known = { ledger: 0, subledger: 0, difference: 0, ready: true };
    mocks.rpc.mockResolvedValue({
      data: {
        AR: known,
        AP: known,
        inventory: known,
        bank: { ledger: 0, subledger: null, difference: null, ready: false },
      },
      error: null,
    });
    expect((await readFinancialReconciliation(company, '2026-01-01')).bank).toMatchObject({
      subledger: null,
      difference: null,
      ready: false,
    });
    mocks.rpc.mockResolvedValue({ data: { AR: known }, error: null });
    await expect(readFinancialReconciliation(company, '2026-01-01')).rejects.toMatchObject({
      code: 'response',
    });
  });
  it('uses exact import, matching and approval RPC contracts', async () => {
    const rows = [
      { external_id: 'LOCAL', booked_on: '2026-01-01', description: 'Local row', amount: '-25.00' },
    ];
    await importBankStatement(
      company,
      item,
      '2026-01-01',
      '2026-01-31',
      '100.00',
      '75.00',
      rows,
      other,
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'import_bank_statement',
      expect.objectContaining({
        p_company: company,
        p_rows: rows,
        p_request: other,
        p_closing: '75.00',
      }),
    );
    await matchBankStatementLine(
      company,
      item,
      [{ journal_line_id: other, amount: '-25.00' }],
      company,
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith('match_bank_statement_line', {
      p_company: company,
      p_line: item,
      p_allocations: [{ journal_line_id: other, amount: '-25.00' }],
      p_request: company,
    });
    await approveOpeningJournal(company, { id: item, version: 3 } as BusinessRecord, 'Review');
    expect(mocks.rpc).toHaveBeenLastCalledWith('approve_opening_journal', {
      p_company: company,
      p_record: item,
      p_expected_version: 3,
      p_reason: 'Review',
    });
    await postFinancialYearClose(company, { id: item, version: 2 } as FinancialYearClose, other);
    expect(mocks.rpc).toHaveBeenLastCalledWith('post_financial_year_close', {
      p_company: company,
      p_close: item,
      p_version: 2,
      p_request: other,
    });
  });
  it('never exposes server payloads or credentials in thrown transport errors', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'private password=test' },
    });
    await expect(financialRpc('financial_workspace', company)).rejects.toMatchObject({
      code: '42501',
      message: 'Financial workflow request was not completed.',
    });
    mocks.rpc.mockRejectedValue(new Error('private transport details'));
    await expect(financialRpc('financial_workspace', company)).rejects.toBeInstanceOf(
      FinancialWorkflowError,
    );
  });
});
describe('Allocation validation', () => {
  it('balances pennies exactly and permits explicit unapplied customer advances', () => {
    expect(() =>
      validateSupplierAllocations('0.30', [
        { bill_id: item, amount: '0.10' },
        { bill_id: other, amount: '0.20' },
      ]),
    ).not.toThrow();
    expect(() => validateCustomerAllocations('100', [])).not.toThrow();
    expect(() =>
      validateCustomerAllocations('100', [{ invoice_id: item, amount: '40' }]),
    ).not.toThrow();
  });
  it('rejects duplicate, negative, over-precision and unbalanced supplier allocations', () => {
    for (const rows of [
      [
        { bill_id: item, amount: '5' },
        { bill_id: item, amount: '5' },
      ],
      [{ bill_id: item, amount: '-10' }],
      [{ bill_id: item, amount: '10.001' }],
      [{ bill_id: item, amount: '9.99' }],
    ])
      expect(() => validateSupplierAllocations('10', rows)).toThrow();
    expect(() =>
      validateCustomerAllocations('10', [{ invoice_id: item, amount: '10.01' }]),
    ).toThrow();
  });
});
describe('Bank statement CSV intake', () => {
  it('supports BOM, reordered headers and quoted/escaped descriptions without losing signs or decimals', () => {
    expect(
      parseBankStatementCsv(
        '\uFEFFamount,description,external_id,booked_on\r\n-25.00,"Fee, ""local""",A,2026-01-01\r\n400.00,Receipt,B,2026-01-02\r\n',
      ),
    ).toEqual([
      { external_id: 'A', booked_on: '2026-01-01', description: 'Fee, "local"', amount: '-25.00' },
      { external_id: 'B', booked_on: '2026-01-02', description: 'Receipt', amount: '400.00' },
    ]);
  });
  it.each([
    'A,2026-02-30,Fee,-25',
    'A,2026-01-01,Fee,-25.001',
    'A,2026-01-01,Fee,0',
    'A,2026-01-01,"Unclosed,-25',
    'A,2026-01-01,Fee,-25\nA,2026-01-02,Fee,-1',
  ])('rejects invalid bank rows before sending requests: %s', (rows) => {
    expect(() =>
      parseBankStatementCsv('external_id,booked_on,description,amount\n' + rows),
    ).toThrow();
  });
});
