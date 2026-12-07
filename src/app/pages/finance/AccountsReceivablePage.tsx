import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  applyCustomerAdvance,
  FinancialWorkflowError,
  listFinancialReceivableAging,
  readCustomerStatement,
  recordCustomerReceipt,
  validateCustomerAllocations,
  type CustomerReceipt,
  type CustomerStatement,
  type ReceivableAge,
} from '../../../services/financialWorkflowsService';
import {
  FinancialError,
  FinancialWorkflowNav,
  useFinancialWorkspace,
} from '../../components/erp/FinancialWorkspace';
import {
  Button,
  DataTable,
  DetailDrawer,
  FormField,
  LoadingSkeleton,
  PageHeader,
  Panel,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import { downloadCsv } from '../../utils/reporting';

const today = () => new Date().toISOString().slice(0, 10);
export default function AccountsReceivablePage() {
  const { t } = useTranslation('financialWorkflows');
  const state = useFinancialWorkspace();
  const { workspace: data, company, canWrite } = state;
  const format = useWorkspaceFormat();
  const [customer, setCustomer] = useState(''),
    [asOf, setAsOf] = useState(today),
    [search, setSearch] = useState('');
  const [aging, setAging] = useState<ReceivableAge[]>(),
    [readError, setReadError] = useState<unknown>();
  const [statement, setStatement] = useState<CustomerStatement>();
  const [statementLoading, setStatementLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false),
    [advance, setAdvance] = useState<CustomerReceipt>();
  const [receipt, setReceipt] = useState({
    customer: '',
    bank: '',
    amount: '',
    date: today(),
    reference: '',
  });
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [allocationError, setAllocationError] = useState(false);
  const request = useRef(''),
    scope = useRef(0),
    statementVersion = useRef(0);
  const currency = data?.policy?.currency_code || state.user?.company?.currency || 'SAR';
  const name = (id: string) => data?.customers.find((item) => item.id === id)?.company_name || id;
  useEffect(() => {
    scope.current++;
    setFormOpen(false);
    setStatement(undefined);
    setCustomer('');
    return () => {
      scope.current++;
      statementVersion.current++;
    };
  }, [company, state.user?.id]);
  useEffect(() => {
    let active = true;
    setAging(undefined);
    setStatement(undefined);
    setReadError(undefined);
    statementVersion.current++;
    if (company && asOf)
      void listFinancialReceivableAging(company, asOf, customer).then(
        (rows) => {
          if (active) setAging(rows);
        },
        (cause) => {
          if (active) setReadError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [company, asOf, customer, data]);
  async function loadStatement() {
    if (!customer) return;
    const current = scope.current,
      version = ++statementVersion.current;
    setStatementLoading(true);
    setReadError(undefined);
    try {
      const value = await readCustomerStatement(company, customer, asOf);
      if (current === scope.current && version === statementVersion.current) setStatement(value);
    } catch (cause) {
      if (current === scope.current && version === statementVersion.current) setReadError(cause);
    } finally {
      if (version === statementVersion.current) setStatementLoading(false);
    }
  }
  function startReceipt(existing?: CustomerReceipt) {
    setAdvance(existing);
    setAllocationError(false);
    setAllocations({});
    setReceipt({
      customer: existing?.customer_id || customer,
      bank: '',
      amount: existing ? String(existing.remaining_advance) : '',
      date: today(),
      reference: '',
    });
    request.current = crypto.randomUUID();
    setFormOpen(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canWrite) return;
    const selected = Object.entries(allocations)
      .filter(([, amount]) => amount !== '' && Number(amount) !== 0)
      .map(([invoice_id, amount]) => ({ invoice_id, amount }));
    try {
      validateCustomerAllocations(receipt.amount, selected);
      if (advance && !selected.length) throw new FinancialWorkflowError('allocations');
      setAllocationError(false);
    } catch {
      setAllocationError(true);
      return;
    }
    const saved = await state.execute(() =>
      advance
        ? applyCustomerAdvance(
            company,
            advance.id,
            receipt.date,
            selected,
            receipt.reference,
            request.current,
          )
        : recordCustomerReceipt(
            company,
            receipt.customer,
            receipt.bank,
            receipt.amount,
            receipt.date,
            selected,
            receipt.reference,
            request.current,
          ),
    );
    if (saved) setFormOpen(false);
  }
  const invoices = (data?.receivable_invoices || []).filter(
    (row) =>
      (!customer || row.customer_id === customer) &&
      `${row.invoice_number} ${name(row.customer_id)}`.toLowerCase().includes(search.toLowerCase()),
  );
  const advances = (data?.customer_receipts || []).filter(
    (row) => Number(row.remaining_advance) > 0 && (!customer || row.customer_id === customer),
  );
  const allocationInvoices = (data?.receivable_invoices || []).filter(
    (row) => row.customer_id === receipt.customer && Number(row.amount_due) > 0,
  );
  return (
    <section className="ws-page">
      <PageHeader
        title={t('receivableTitle')}
        description={t('receivableDescription')}
        actions={
          <>
            {canWrite && (
              <Button
                variant="primary"
                disabled={state.loading || state.busy || !data}
                onClick={() => startReceipt()}
              >
                {t('newReceipt')}
              </Button>
            )}
            <Button disabled={state.loading || state.busy} onClick={() => void state.reload()}>
              {t('refresh')}
            </Button>
          </>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError error={state.error} retry={() => void state.reload()} />
      {state.saved && (
        <p role="status" className="ws-inline-message ws-success">
          {t('saved')}
        </p>
      )}
      {!canWrite && <p className="ws-inline-message">{t('readOnly')}</p>}
      <Link className="ws-btn ws-btn-secondary w-fit" to="/finance/invoicing">
        {t('viewInvoices')}
      </Link>
      {state.loading ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <>
          <Panel title={t('AR')} description={t('currentBalancesHint')}>
            <div className="ws-filterbar">
              <FormField label={t('customer')} htmlFor="ar-customer">
                <select
                  id="ar-customer"
                  className="ws-input"
                  value={customer}
                  onChange={(event) => setCustomer(event.target.value)}
                >
                  <option value="">{t('allCustomers')}</option>
                  {data?.customers.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.company_name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t('search')} htmlFor="ar-search">
                <input
                  id="ar-search"
                  className="ws-input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </FormField>
            </div>
            <DataTable
              rows={invoices}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'invoice',
                  label: t('customerInvoice'),
                  render: (row) => row.invoice_number,
                },
                { key: 'customer', label: t('customer'), render: (row) => name(row.customer_id) },
                { key: 'due', label: t('due'), render: (row) => format.date(row.due_date) },
                {
                  key: 'outstanding',
                  label: t('outstanding'),
                  render: (row) => format.money(row.amount_due, row.currency_code),
                },
              ]}
            />
          </Panel>
          <Panel
            title={t('customerAging')}
            actions={
              <Button
                disabled={!aging}
                onClick={() =>
                  downloadCsv(
                    'receivable-aging',
                    (aging || []).map((row) => ({
                      [t('customerInvoice')]: row.invoice_number,
                      [t('customer')]: name(row.customer_id),
                      [t('due')]: row.due_date,
                      [t('outstanding')]: row.outstanding,
                      [t('daysOverdue')]: row.overdue_days,
                      [t('bucket')]: t(row.bucket),
                    })),
                  )
                }
              >
                {t('export')}
              </Button>
            }
          >
            <div className="ws-filterbar">
              <FormField label={t('asOf')} htmlFor="ar-as-of">
                <input
                  id="ar-as-of"
                  type="date"
                  required
                  max={today()}
                  className="ws-input"
                  value={asOf}
                  onChange={(event) => setAsOf(event.target.value)}
                />
              </FormField>
              <Button
                disabled={!customer || !asOf || statementLoading}
                loading={statementLoading}
                onClick={() => void loadStatement()}
              >
                {t('loadStatement')}
              </Button>
            </div>
            <FinancialError error={readError} />
            {!aging && !readError ? (
              <LoadingSkeleton rows={3} />
            ) : (
              <DataTable
                rows={aging || []}
                getRowKey={(row) => row.invoice_id}
                emptyTitle={t('noRows')}
                columns={[
                  {
                    key: 'invoice',
                    label: t('customerInvoice'),
                    render: (row) => row.invoice_number,
                  },
                  { key: 'customer', label: t('customer'), render: (row) => name(row.customer_id) },
                  {
                    key: 'outstanding',
                    label: t('outstanding'),
                    render: (row) => format.money(row.outstanding, row.currency_code),
                  },
                  {
                    key: 'overdue',
                    label: t('daysOverdue'),
                    render: (row) => format.number(row.overdue_days),
                  },
                  { key: 'bucket', label: t('bucket'), render: (row) => t(row.bucket) },
                ]}
              />
            )}
          </Panel>
          {statement && (
            <Panel
              title={t('customerStatement')}
              description={`${t('balance')}: ${format.money(statement.balance, currency)} · ${t('remainingAdvance')}: ${format.money(statement.unapplied_advances, currency)}`}
              actions={
                <Button
                  onClick={() =>
                    downloadCsv(
                      'customer-statement',
                      statement.entries.map((row) => ({
                        [t('date')]: row.date,
                        [t('reference')]: row.reference,
                        [t('kind')]: t(row.kind),
                        [t('debit')]: row.debit,
                        [t('credit')]: row.credit,
                        [t('balance')]: row.balance,
                      })),
                    )
                  }
                >
                  {t('export')}
                </Button>
              }
            >
              <DataTable
                rows={statement.entries}
                getRowKey={(row) => `${row.kind}:${row.document_id}`}
                emptyTitle={t('noRows')}
                columns={[
                  { key: 'date', label: t('date'), render: (row) => format.date(row.date) },
                  { key: 'reference', label: t('reference'), render: (row) => row.reference },
                  { key: 'kind', label: t('kind'), render: (row) => t(row.kind) },
                  {
                    key: 'debit',
                    label: t('debit'),
                    render: (row) => format.money(row.debit, currency),
                  },
                  {
                    key: 'credit',
                    label: t('credit'),
                    render: (row) => format.money(row.credit, currency),
                  },
                  {
                    key: 'balance',
                    label: t('balance'),
                    render: (row) => format.money(row.balance, currency),
                  },
                ]}
              />
            </Panel>
          )}
          <Panel title={t('advances')} description={t('advanceHint')}>
            <DataTable
              rows={advances}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                { key: 'customer', label: t('customer'), render: (row) => name(row.customer_id) },
                {
                  key: 'date',
                  label: t('receiptDate'),
                  render: (row) => format.date(row.receipt_date),
                },
                { key: 'reference', label: t('reference'), render: (row) => row.reference },
                {
                  key: 'amount',
                  label: t('remainingAdvance'),
                  render: (row) => format.money(row.remaining_advance, currency),
                },
                {
                  key: 'actions',
                  label: t('actions'),
                  render: (row) =>
                    canWrite && (
                      <Button disabled={state.busy} onClick={() => startReceipt(row)}>
                        {t('applyAdvance')}
                      </Button>
                    ),
                },
              ]}
            />
          </Panel>
        </>
      )}
      <DetailDrawer
        open={formOpen}
        onClose={() => {
          if (!state.busy) setFormOpen(false);
        }}
        wide
        title={t(advance ? 'applyAdvance' : 'newReceipt')}
        description={t(advance ? 'advanceHint' : 'receiptHint')}
      >
        <form onSubmit={save} className="space-y-4">
          <FinancialError error={state.error} />
          {allocationError && (
            <p role="alert" className="ws-inline-message ws-error">
              {t(advance ? 'advanceAllocationError' : 'customerAllocationError')}
            </p>
          )}
          <fieldset disabled={state.busy} className="space-y-4">
            <div className="ws-form-grid">
              <FormField label={t('customer')} htmlFor="receipt-customer">
                <select
                  id="receipt-customer"
                  required
                  disabled={!!advance}
                  className="ws-input"
                  value={receipt.customer}
                  onChange={(event) => {
                    setReceipt({ ...receipt, customer: event.target.value });
                    setAllocations({});
                  }}
                >
                  <option value="">{t('noSelection')}</option>
                  {data?.customers.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.company_name}
                    </option>
                  ))}
                </select>
              </FormField>
              {!advance && (
                <FormField label={t('bankAccount')} htmlFor="receipt-bank">
                  <select
                    id="receipt-bank"
                    required
                    className="ws-input"
                    value={receipt.bank}
                    onChange={(event) => setReceipt({ ...receipt, bank: event.target.value })}
                  >
                    <option value="">{t('noSelection')}</option>
                    {data?.bank_accounts
                      .filter((row) => row.is_active)
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name} · {row.currency_code}
                        </option>
                      ))}
                  </select>
                </FormField>
              )}
              <FormField
                label={t(advance ? 'remainingAdvance' : 'amount')}
                htmlFor="receipt-amount"
              >
                <input
                  id="receipt-amount"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  readOnly={!!advance}
                  className="ws-input"
                  value={receipt.amount}
                  onChange={(event) => setReceipt({ ...receipt, amount: event.target.value })}
                />
              </FormField>
              <FormField
                label={t(advance ? 'allocationDate' : 'receiptDate')}
                htmlFor="receipt-date"
              >
                <input
                  id="receipt-date"
                  type="date"
                  required
                  max={today()}
                  min={advance?.receipt_date}
                  className="ws-input"
                  value={receipt.date}
                  onChange={(event) => setReceipt({ ...receipt, date: event.target.value })}
                />
              </FormField>
              <FormField label={t('reference')} htmlFor="receipt-reference">
                <input
                  id="receipt-reference"
                  required
                  maxLength={120}
                  className="ws-input"
                  value={receipt.reference}
                  onChange={(event) => setReceipt({ ...receipt, reference: event.target.value })}
                />
              </FormField>
            </div>
            <DataTable
              rows={allocationInvoices}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'invoice',
                  label: t('customerInvoice'),
                  render: (row) => row.invoice_number,
                },
                {
                  key: 'outstanding',
                  label: t('outstanding'),
                  render: (row) => format.money(row.amount_due, row.currency_code),
                },
                {
                  key: 'allocation',
                  label: t('allocation'),
                  render: (row) => (
                    <input
                      className="ws-input"
                      aria-label={`${t('allocation')} ${row.invoice_number}`}
                      type="number"
                      min="0"
                      step="0.01"
                      max={row.amount_due}
                      value={allocations[row.id] || ''}
                      onChange={(event) =>
                        setAllocations({ ...allocations, [row.id]: event.target.value })
                      }
                    />
                  ),
                },
              ]}
            />
          </fieldset>
          <Button variant="primary" type="submit" loading={state.busy} disabled={!canWrite}>
            {t('save')}
          </Button>
        </form>
      </DetailDrawer>
    </section>
  );
}
