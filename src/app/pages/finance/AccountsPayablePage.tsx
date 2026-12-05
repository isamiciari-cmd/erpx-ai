import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw } from 'lucide-react';
import {
  saveSupplierBill,
  transitionSupplierBill,
  recordSupplierPayment,
  listPayableAging,
  readSupplierStatement,
  type PayableAge,
  type SupplierBill,
  type SupplierBillLine,
  type SupplierStatement,
} from '../../../services/financialWorkflowsService';
import {
  FinancialError,
  FinancialWorkflowNav,
  useFinancialWorkspace,
} from '../../components/erp/FinancialWorkspace';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DetailDrawer,
  FormField,
  LoadingSkeleton,
  PageHeader,
  Panel,
  StatusBadge,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import { downloadCsv } from '../../utils/reporting';

const today = () => new Date().toISOString().slice(0, 10);
const line = (): SupplierBillLine => ({
  product_id: '',
  warehouse_id: '',
  quantity: '1',
  unit_cost: '0',
  vat_rate: '15',
});
export default function AccountsPayablePage() {
  const { t } = useTranslation('financialWorkflows');
  const state = useFinancialWorkspace();
  const { workspace: data, company, canWrite, busy, error, execute } = state;
  const format = useWorkspaceFormat();
  const [search, setSearch] = useState(''),
    [supplier, setSupplier] = useState(''),
    [asOf, setAsOf] = useState(today);
  const [aging, setAging] = useState<{ key: string; rows: PayableAge[] }>();
  const [agingError, setAgingError] = useState<unknown>();
  const [statement, setStatement] = useState<{ key: string; value: SupplierStatement }>();
  const [viewing, setViewing] = useState<SupplierBill>();
  const [editing, setEditing] = useState<SupplierBill>();
  const [formOpen, setFormOpen] = useState(false);
  const [document, setDocument] = useState({
    supplier_id: '',
    invoice_number: '',
    invoice_date: today(),
    due_date: today(),
    lines: [line()],
  });
  const [transition, setTransition] = useState<{ bill: SupplierBill; target: string }>();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [payment, setPayment] = useState({
    supplier: '',
    bank: '',
    amount: '',
    date: today(),
    reference: '',
  });
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [paymentAging, setPaymentAging] = useState<PayableAge[]>([]);
  const paymentRequest = useRef(''),
    requests = useRef(new Map<string, string>());
  const scope = useRef(0);
  const key = `${company}:${asOf}:${supplier}`;
  useEffect(() => {
    scope.current++;
    setViewing(undefined);
    setFormOpen(false);
    setPaymentOpen(false);
    setStatement(undefined);
    return () => {
      scope.current++;
    };
  }, [company, state.user?.id]);
  useEffect(() => {
    let active = true;
    setAging(undefined);
    setAgingError(undefined);
    setStatement(undefined);
    if (company && asOf)
      void listPayableAging(company, asOf, supplier).then(
        (rows) => {
          if (active) setAging({ key, rows });
        },
        (cause) => {
          if (active) setAgingError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [company, asOf, supplier, key, data]);
  useEffect(() => {
    let active = true;
    setPaymentAging([]);
    if (paymentOpen && payment.supplier && payment.date)
      void listPayableAging(company, payment.date, payment.supplier).then(
        (rows) => {
          if (active) setPaymentAging(rows);
        },
        (cause) => {
          if (active) state.setError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [company, paymentOpen, payment.supplier, payment.date]);
  const supplierName = (id: string) =>
    data?.suppliers.find((row) => row.id === id)?.company_name || id;
  const billRows = (data?.bills || []).filter(
    (bill) =>
      (!supplier || bill.supplier_id === supplier) &&
      `${bill.invoice_number} ${supplierName(bill.supplier_id)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const currency = state.user?.company?.currency || 'SAR';
  function startBill(bill?: SupplierBill) {
    setViewing(undefined);
    setEditing(bill);
    setDocument(
      bill
        ? {
            supplier_id: bill.supplier_id,
            invoice_number: bill.invoice_number,
            invoice_date: bill.invoice_date,
            due_date: bill.due_date,
            lines: bill.lines.map((value) => ({ ...value })),
          }
        : {
            supplier_id: supplier || '',
            invoice_number: '',
            invoice_date: today(),
            due_date: today(),
            lines: [line()],
          },
    );
    setFormOpen(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canWrite) return;
    if (
      await execute(() =>
        saveSupplierBill(
          company,
          { ...document, branch_id: editing?.branch_id ?? state.user?.branch_id ?? null },
          editing,
        ),
      )
    )
      setFormOpen(false);
  }
  function requestFor(value: string) {
    if (!requests.current.has(value)) requests.current.set(value, crypto.randomUUID());
    return requests.current.get(value)!;
  }
  async function commitTransition() {
    if (!transition) return;
    const { bill, target } = transition,
      intent = `${bill.id}:${bill.version}:${target}`;
    if (await execute(() => transitionSupplierBill(company, bill, target, requestFor(intent)))) {
      requests.current.delete(intent);
      setTransition(undefined);
      setViewing(undefined);
    }
  }
  function newPayment() {
    paymentRequest.current = crypto.randomUUID();
    setPayment({ supplier: supplier || '', bank: '', amount: '', date: asOf, reference: '' });
    setAllocations({});
    setPaymentOpen(true);
  }
  async function pay(event: FormEvent) {
    event.preventDefault();
    if (!canWrite) return;
    const rows = Object.entries(allocations)
      .filter(([, amount]) => amount !== '' && Number(amount) !== 0)
      .map(([bill_id, amount]) => ({ bill_id, amount }));
    if (
      await execute(() =>
        recordSupplierPayment(
          company,
          payment.supplier,
          payment.bank,
          payment.amount,
          payment.date,
          rows,
          payment.reference,
          paymentRequest.current,
        ),
      )
    )
      setPaymentOpen(false);
  }
  return (
    <section className="ws-page">
      <PageHeader
        title={t('payables')}
        description={t('apDescription')}
        actions={
          <>
            <Button
              disabled={busy || state.loading}
              onClick={() => void state.reload()}
              icon={<RefreshCw size={16} />}
            >
              {t('refresh')}
            </Button>
            {canWrite && (
              <>
                <Button onClick={newPayment} disabled={busy || !data}>
                  {t('newPayment')}
                </Button>
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => startBill()}
                  disabled={busy || !data}
                >
                  {t('newBill')}
                </Button>
              </>
            )}
          </>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError error={error} retry={() => void state.reload()} />
      {state.saved && (
        <p className="ws-inline-message ws-success" role="status">
          {t('saved')}
        </p>
      )}
      {!canWrite && <p className="ws-inline-message">{t('readOnly')}</p>}
      <div className="ws-filterbar">
        <FormField label={t('search')} htmlFor="ap-search">
          <input
            id="ap-search"
            className="ws-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </FormField>
        <FormField label={t('supplier')} htmlFor="ap-supplier">
          <select
            id="ap-supplier"
            className="ws-input"
            value={supplier}
            onChange={(event) => setSupplier(event.target.value)}
          >
            <option value="">{t('allSuppliers')}</option>
            {data?.suppliers.map((row) => (
              <option key={row.id} value={row.id}>
                {row.company_name}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      {state.loading && !data ? (
        <LoadingSkeleton rows={5} />
      ) : (
        data && (
          <Panel title={t('payables')}>
            <DataTable
              rows={billRows}
              getRowKey={(bill) => bill.id}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'number',
                  label: t('invoiceNumber'),
                  render: (bill) => (
                    <button className="underline" onClick={() => setViewing(bill)}>
                      <bdi>{bill.invoice_number}</bdi>
                    </button>
                  ),
                },
                {
                  key: 'supplier',
                  label: t('supplier'),
                  render: (bill) => supplierName(bill.supplier_id),
                },
                { key: 'date', label: t('date'), render: (bill) => format.date(bill.invoice_date) },
                { key: 'due', label: t('due'), render: (bill) => format.date(bill.due_date) },
                {
                  key: 'total',
                  label: t('total'),
                  render: (bill) => format.money(bill.total_amount, bill.currency_code || currency),
                },
                {
                  key: 'status',
                  label: t('status'),
                  render: (bill) => (
                    <StatusBadge status={bill.status}>
                      {t(bill.status, { defaultValue: bill.status })}
                    </StatusBadge>
                  ),
                },
              ]}
            />
          </Panel>
        )
      )}
      <Panel
        title={t('aging')}
        actions={
          <>
            <FormField label={t('asOf')} htmlFor="ap-asof">
              <input
                id="ap-asof"
                className="ws-input"
                type="date"
                max={today()}
                value={asOf}
                onChange={(event) => setAsOf(event.target.value)}
              />
            </FormField>
            <Button
              disabled={!aging?.rows.length}
              onClick={() =>
                downloadCsv(
                  'supplier-aging',
                  (aging?.rows || []).map((row) => ({
                    [t('invoiceNumber')]: row.invoice_number,
                    [t('supplier')]: supplierName(row.supplier_id),
                    [t('due')]: row.due_date,
                    [t('outstanding')]: row.outstanding,
                    [t('daysOverdue')]: row.overdue_days,
                    [t('asOf')]: asOf,
                  })),
                )
              }
            >
              {t('export')}
            </Button>
          </>
        }
      >
        <FinancialError error={agingError} />
        {aging?.key === key ? (
          <DataTable
            rows={aging.rows}
            getRowKey={(row) => row.bill_id}
            emptyTitle={t('noRows')}
            columns={[
              { key: 'bill', label: t('invoiceNumber'), render: (row) => row.invoice_number },
              {
                key: 'supplier',
                label: t('supplier'),
                render: (row) => supplierName(row.supplier_id),
              },
              { key: 'due', label: t('due'), render: (row) => format.date(row.due_date) },
              {
                key: 'days',
                label: t('daysOverdue'),
                render: (row) => format.number(row.overdue_days),
              },
              {
                key: 'balance',
                label: t('outstanding'),
                render: (row) => format.money(row.outstanding, currency),
              },
            ]}
          />
        ) : (
          !agingError && <LoadingSkeleton rows={3} />
        )}
      </Panel>
      <Panel
        title={t('statement')}
        actions={
          <Button
            disabled={!supplier || busy}
            onClick={async () => {
              const request = scope.current;
              try {
                const value = await readSupplierStatement(company, supplier, asOf);
                if (request === scope.current) setStatement({ key, value });
              } catch (cause) {
                if (request === scope.current) state.setError(cause);
              }
            }}
          >
            {t('loadStatement')}
          </Button>
        }
      >
        {!supplier && <p className="ws-muted">{t('noSelection')}</p>}
        {statement?.key === key && (
          <>
            <p className="mb-4 font-semibold">
              {t('balance')}: {format.money(statement.value.balance, currency)}
            </p>
            <DataTable
              rows={statement.value.entries.map((row, index) => ({ ...row, index }))}
              getRowKey={(row) => String(row.index)}
              emptyTitle={t('noRows')}
              columns={[
                { key: 'date', label: t('date'), render: (row) => format.date(row.date) },
                { key: 'reference', label: t('reference'), render: (row) => row.reference },
                {
                  key: 'kind',
                  label: t('kind'),
                  render: (row) => t(row.kind, { defaultValue: row.kind }),
                },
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
          </>
        )}
      </Panel>
      <DetailDrawer
        open={!!viewing}
        onClose={() => {
          if (!busy) setViewing(undefined);
        }}
        title={viewing?.invoice_number || t('details')}
        footer={
          viewing &&
          canWrite && (
            <>
              {viewing.status === 'draft' && (
                <Button onClick={() => startBill(viewing)}>{t('editBill')}</Button>
              )}
              {['draft', 'submitted', 'approved'].includes(viewing.status) && (
                <Button
                  variant="primary"
                  disabled={
                    busy ||
                    (viewing.status === 'submitted' && viewing.created_by === state.user?.id)
                  }
                  onClick={() =>
                    setTransition({
                      bill: viewing,
                      target:
                        viewing.status === 'draft'
                          ? 'submitted'
                          : viewing.status === 'submitted'
                            ? 'approved'
                            : 'posted',
                    })
                  }
                >
                  {t(
                    viewing.status === 'draft'
                      ? 'submit'
                      : viewing.status === 'submitted'
                        ? 'approve'
                        : 'post',
                  )}
                </Button>
              )}
            </>
          )
        }
      >
        {viewing && (
          <div className="space-y-5">
            <StatusBadge status={viewing.status}>
              {t(viewing.status, { defaultValue: viewing.status })}
            </StatusBadge>
            <p>
              {supplierName(viewing.supplier_id)} · {format.date(viewing.invoice_date)}
            </p>
            <dl className="grid grid-cols-2 gap-3">
              {[
                ['net', viewing.net_amount],
                ['vat', viewing.vat_amount],
                ['total', viewing.total_amount],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt>{t(String(label))}</dt>
                  <dd>{format.money(Number(value), viewing.currency_code || currency)}</dd>
                </div>
              ))}
            </dl>
            <p className="ws-muted text-sm">{t('reviewHint')}</p>
            <p className="ws-muted text-sm">{t('billHint')}</p>
            <DataTable
              rows={viewing.lines.map((row, index) => ({ ...row, index }))}
              getRowKey={(row) => String(row.index)}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'product',
                  label: t('product'),
                  render: (row) =>
                    data?.products.find((product) => product.id === row.product_id)?.product_name ||
                    row.product_id,
                },
                {
                  key: 'quantity',
                  label: t('quantity'),
                  render: (row) => format.number(row.quantity),
                },
                {
                  key: 'cost',
                  label: t('unitCost'),
                  render: (row) => format.money(row.unit_cost, currency),
                },
                { key: 'vat', label: t('taxRate'), render: (row) => format.number(row.vat_rate) },
              ]}
            />
            {viewing.journal_id && (
              <p className="ws-muted break-all">
                {t('journal')}: <bdi>{viewing.journal_id}</bdi>
              </p>
            )}
          </div>
        )}
      </DetailDrawer>
      <DetailDrawer
        open={formOpen}
        onClose={() => {
          if (!busy) setFormOpen(false);
        }}
        title={t(editing ? 'editBill' : 'newBill')}
        description={t('billHint')}
        wide
        footer={
          <>
            <Button disabled={busy} onClick={() => setFormOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" form="supplier-bill-form" variant="primary" loading={busy}>
              {t('save')}
            </Button>
          </>
        }
      >
        <form id="supplier-bill-form" onSubmit={save} className="space-y-5">
          <FinancialError error={error} />
          <fieldset disabled={busy} className="space-y-5">
            <div className="ws-form-grid">
              <FormField label={t('supplier')} htmlFor="bill-supplier">
                <select
                  id="bill-supplier"
                  className="ws-input"
                  required
                  value={document.supplier_id}
                  onChange={(event) =>
                    setDocument({ ...document, supplier_id: event.target.value })
                  }
                >
                  <option value="">{t('noSelection')}</option>
                  {data?.suppliers.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.company_name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t('invoiceNumber')} htmlFor="bill-number">
                <input
                  id="bill-number"
                  className="ws-input"
                  required
                  maxLength={100}
                  value={document.invoice_number}
                  onChange={(event) =>
                    setDocument({ ...document, invoice_number: event.target.value })
                  }
                />
              </FormField>
              <FormField label={t('date')} htmlFor="bill-date">
                <input
                  id="bill-date"
                  className="ws-input"
                  type="date"
                  required
                  max={today()}
                  value={document.invoice_date}
                  onChange={(event) =>
                    setDocument({ ...document, invoice_date: event.target.value })
                  }
                />
              </FormField>
              <FormField label={t('due')} htmlFor="bill-due">
                <input
                  id="bill-due"
                  className="ws-input"
                  type="date"
                  required
                  min={document.invoice_date}
                  value={document.due_date}
                  onChange={(event) => setDocument({ ...document, due_date: event.target.value })}
                />
              </FormField>
            </div>
            {document.lines.map((item, index) => {
              const change = (patch: Partial<SupplierBillLine>) =>
                setDocument((previous) => ({
                  ...previous,
                  lines: previous.lines.map((value, position) =>
                    position === index ? { ...value, ...patch } : value,
                  ),
                }));
              return (
                <div key={index} className="rounded-xl border p-4 space-y-3">
                  <div className="ws-form-grid">
                    <FormField label={t('product')} htmlFor={`bill-product-${index}`}>
                      <select
                        id={`bill-product-${index}`}
                        required
                        className="ws-input"
                        value={item.product_id}
                        onChange={(event) => {
                          const product = data?.products.find(
                            (row) => row.id === event.target.value,
                          );
                          change({
                            product_id: event.target.value,
                            unit_cost: String(product?.cost_price ?? 0),
                          });
                        }}
                      >
                        <option value="">{t('noSelection')}</option>
                        {data?.products.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.sku} · {row.product_name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label={t('warehouse')} htmlFor={`bill-warehouse-${index}`}>
                      <select
                        id={`bill-warehouse-${index}`}
                        className="ws-input"
                        required
                        value={item.warehouse_id}
                        onChange={(event) => change({ warehouse_id: event.target.value })}
                      >
                        <option value="">{t('noSelection')}</option>
                        {data?.warehouses.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    {(['quantity', 'unit_cost', 'vat_rate'] as const).map((field) => (
                      <FormField
                        key={field}
                        label={t(
                          field === 'quantity'
                            ? 'quantity'
                            : field === 'unit_cost'
                              ? 'unitCost'
                              : 'taxRate',
                        )}
                        htmlFor={`bill-${field}-${index}`}
                      >
                        <input
                          id={`bill-${field}-${index}`}
                          className="ws-input"
                          type="number"
                          min={field === 'quantity' ? '0.001' : '0'}
                          max={field === 'vat_rate' ? '100' : undefined}
                          step={field === 'quantity' ? '0.001' : '0.01'}
                          required
                          value={item[field]}
                          onChange={(event) => change({ [field]: event.target.value })}
                        />
                      </FormField>
                    ))}
                  </div>
                  <Button
                    disabled={document.lines.length === 1}
                    onClick={() =>
                      setDocument((previous) => ({
                        ...previous,
                        lines: previous.lines.filter((_, position) => position !== index),
                      }))
                    }
                  >
                    {t('remove')}
                  </Button>
                </div>
              );
            })}
            <Button
              icon={<Plus size={16} />}
              onClick={() =>
                setDocument((previous) => ({ ...previous, lines: [...previous.lines, line()] }))
              }
            >
              {t('addLine')}
            </Button>
          </fieldset>
        </form>
      </DetailDrawer>
      <DetailDrawer
        open={paymentOpen}
        onClose={() => {
          if (!busy) setPaymentOpen(false);
        }}
        title={t('newPayment')}
        description={t('allocationHint')}
        wide
        footer={
          <>
            <Button disabled={busy} onClick={() => setPaymentOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" form="supplier-payment-form" variant="primary" loading={busy}>
              {t('savePayment')}
            </Button>
          </>
        }
      >
        <form id="supplier-payment-form" onSubmit={pay} className="space-y-5">
          <FinancialError error={error} />
          <fieldset disabled={busy} className="space-y-4">
            <div className="ws-form-grid">
              <FormField label={t('supplier')} htmlFor="payment-supplier">
                <select
                  id="payment-supplier"
                  className="ws-input"
                  required
                  value={payment.supplier}
                  onChange={(event) => {
                    setPayment({ ...payment, supplier: event.target.value });
                    setAllocations({});
                  }}
                >
                  <option value="">{t('noSelection')}</option>
                  {data?.suppliers.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.company_name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t('bankAccount')} htmlFor="payment-bank">
                <select
                  id="payment-bank"
                  className="ws-input"
                  required
                  value={payment.bank}
                  onChange={(event) => setPayment({ ...payment, bank: event.target.value })}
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
              <FormField label={t('amount')} htmlFor="payment-amount">
                <input
                  id="payment-amount"
                  className="ws-input"
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={payment.amount}
                  onChange={(event) => setPayment({ ...payment, amount: event.target.value })}
                />
              </FormField>
              <FormField label={t('paymentDate')} htmlFor="payment-date">
                <input
                  id="payment-date"
                  className="ws-input"
                  required
                  type="date"
                  max={today()}
                  value={payment.date}
                  onChange={(event) => setPayment({ ...payment, date: event.target.value })}
                />
              </FormField>
              <FormField label={t('reference')} htmlFor="payment-reference">
                <input
                  id="payment-reference"
                  className="ws-input"
                  required
                  maxLength={200}
                  value={payment.reference}
                  onChange={(event) => setPayment({ ...payment, reference: event.target.value })}
                />
              </FormField>
            </div>
            <h3 className="font-semibold">{t('allocate')}</h3>
            {paymentAging.map((row) => (
              <FormField
                key={row.bill_id}
                label={`${row.invoice_number} · ${format.money(row.outstanding, currency)}`}
                htmlFor={`allocation-${row.bill_id}`}
              >
                <input
                  id={`allocation-${row.bill_id}`}
                  className="ws-input"
                  type="number"
                  min="0"
                  max={row.outstanding}
                  step="0.01"
                  value={allocations[row.bill_id] || ''}
                  onChange={(event) =>
                    setAllocations((previous) => ({
                      ...previous,
                      [row.bill_id]: event.target.value,
                    }))
                  }
                />
              </FormField>
            ))}
          </fieldset>
        </form>
      </DetailDrawer>
      <ConfirmDialog
        open={!!transition}
        onOpenChange={(open) => {
          if (!open && !busy) setTransition(undefined);
        }}
        title={t(
          transition?.target === 'posted'
            ? 'post'
            : transition?.target === 'approved'
              ? 'approve'
              : 'submit',
        )}
        description={t(transition?.target === 'posted' ? 'billHint' : 'reviewHint')}
        onConfirm={commitTransition}
        busy={busy}
        variant="primary"
      />
    </section>
  );
}
