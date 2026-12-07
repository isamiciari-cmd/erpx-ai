import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  listOpeningBalanceAging,
  settleFinancialOpening,
  type FinancialOpeningAge,
  type FinancialOpeningItem,
} from '../../../services/financialWorkflowsService';
import {
  FinancialError,
  type useFinancialWorkspace,
} from '../../components/erp/FinancialWorkspace';
import {
  Button,
  DataTable,
  DetailDrawer,
  FormField,
  LoadingSkeleton,
  Panel,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import { downloadCsv } from '../../utils/reporting';
const today = () => new Date().toISOString().slice(0, 10);
export default function OpeningSettlementPanel({
  state,
}: {
  state: ReturnType<typeof useFinancialWorkspace>;
}) {
  const { t } = useTranslation('financialWorkflows'),
    format = useWorkspaceFormat();
  const [asOf, setAsOf] = useState(today),
    [aging, setAging] = useState<FinancialOpeningAge[]>(),
    [error, setError] = useState<unknown>();
  const [selected, setSelected] = useState<FinancialOpeningItem>();
  const [form, setForm] = useState({ bank: '', amount: '', date: today(), reference: '' });
  const request = useRef('');
  const data = state.workspace,
    currency = data?.policy?.currency_code || state.user?.company?.currency || 'SAR';
  const name = (kind: string, id: string) =>
    (kind === 'customer'
      ? data?.customers.find((row) => row.id === id)?.company_name
      : kind === 'supplier'
        ? data?.suppliers.find((row) => row.id === id)?.company_name
        : data?.products.find((row) => row.id === id)?.product_name) || id;
  useEffect(() => {
    setSelected(undefined);
  }, [state.company, state.user?.id]);
  useEffect(() => {
    let active = true;
    setAging(undefined);
    setError(undefined);
    if (state.company && asOf)
      void listOpeningBalanceAging(state.company, asOf).then(
        (value) => {
          if (active) setAging(value);
        },
        (cause) => {
          if (active) setError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [state.company, asOf, data]);
  const items = data?.opening_items || [];
  function start(item: FinancialOpeningItem) {
    setSelected(item);
    setForm({ bank: '', amount: String(item.outstanding), date: today(), reference: '' });
    request.current = crypto.randomUUID();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      selected &&
      state.canWrite &&
      state.companyWide &&
      (await state.execute(() =>
        settleFinancialOpening(
          state.company,
          selected.id,
          form.bank,
          form.amount,
          form.date,
          form.reference,
          request.current,
        ),
      ))
    )
      setSelected(undefined);
  }
  return (
    <>
      <Panel title={t('openingControls')} description={t('openingSchedulesHint')}>
        <DataTable
          rows={items}
          getRowKey={(row) => row.id}
          emptyTitle={t('noRows')}
          columns={[
            { key: 'kind', label: t('kind'), render: (row) => t(row.kind) },
            { key: 'entity', label: t('name'), render: (row) => name(row.kind, row.entity_id) },
            { key: 'reference', label: t('reference'), render: (row) => row.reference },
            {
              key: 'status',
              label: t('status'),
              render: (row) => t(row.status, { defaultValue: row.status }),
            },
            {
              key: 'amount',
              label: t('amount'),
              render: (row) => format.money(row.amount, currency),
            },
            {
              key: 'remaining',
              label: t('outstanding'),
              render: (row) =>
                row.kind === 'inventory'
                  ? format.number(row.quantity || 0)
                  : format.money(row.outstanding, currency),
            },
            {
              key: 'actions',
              label: t('actions'),
              render: (row) =>
                row.kind !== 'inventory' &&
                row.status === 'posted' &&
                Number(row.outstanding) > 0 &&
                state.canWrite &&
                state.companyWide && (
                  <Button disabled={state.busy} onClick={() => start(row)}>
                    {t('settleOpening')}
                  </Button>
                ),
            },
          ]}
        />
      </Panel>
      <Panel
        title={t('openingAging')}
        actions={
          <Button
            disabled={!aging?.length}
            onClick={() =>
              downloadCsv(
                'opening-aging',
                (aging || []).map((row) => ({
                  [t('kind')]: t(row.kind),
                  [t('name')]: name(row.kind, row.entity_id),
                  [t('reference')]: row.reference,
                  [t('due')]: row.due_date,
                  [t('outstanding')]: row.outstanding,
                  [t('daysOverdue')]: row.overdue_days,
                })),
              )
            }
          >
            {t('export')}
          </Button>
        }
      >
        <FormField label={t('asOf')} htmlFor="opening-aging-date">
          <input
            id="opening-aging-date"
            required
            type="date"
            max={today()}
            className="ws-input"
            value={asOf}
            onChange={(event) => setAsOf(event.target.value)}
          />
        </FormField>
        <FinancialError error={error} />
        {!aging && !error ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <DataTable
            rows={aging || []}
            getRowKey={(row) => row.item_id}
            emptyTitle={t('noRows')}
            columns={[
              { key: 'kind', label: t('kind'), render: (row) => t(row.kind) },
              { key: 'name', label: t('name'), render: (row) => name(row.kind, row.entity_id) },
              { key: 'reference', label: t('reference'), render: (row) => row.reference },
              { key: 'due', label: t('due'), render: (row) => format.date(row.due_date) },
              {
                key: 'outstanding',
                label: t('outstanding'),
                render: (row) => format.money(row.outstanding, currency),
              },
              {
                key: 'days',
                label: t('daysOverdue'),
                render: (row) => format.number(row.overdue_days),
              },
            ]}
          />
        )}
      </Panel>
      <DetailDrawer
        open={!!selected}
        onClose={() => {
          if (!state.busy) setSelected(undefined);
        }}
        title={t('settleOpening')}
        description={t('settleOpeningHint')}
      >
        <form onSubmit={save} className="space-y-4">
          <FinancialError error={state.error} />
          <fieldset className="ws-form-grid" disabled={state.busy}>
            <FormField label={t('bankAccount')} htmlFor="opening-payment-bank">
              <select
                required
                id="opening-payment-bank"
                className="ws-input"
                value={form.bank}
                onChange={(event) => setForm({ ...form, bank: event.target.value })}
              >
                <option value="">{t('noSelection')}</option>
                {data?.bank_accounts
                  .filter((row) => row.is_active && !row.branch_id)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
              </select>
            </FormField>
            <FormField label={t('amount')} htmlFor="opening-payment-amount">
              <input
                required
                id="opening-payment-amount"
                type="number"
                min="0.01"
                step="0.01"
                max={selected?.outstanding}
                className="ws-input"
                value={form.amount}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
              />
            </FormField>
            <FormField label={t('date')} htmlFor="opening-payment-date">
              <input
                required
                id="opening-payment-date"
                type="date"
                min={selected?.record_date}
                max={today()}
                className="ws-input"
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
              />
            </FormField>
            <FormField label={t('reference')} htmlFor="opening-payment-ref">
              <input
                required
                id="opening-payment-ref"
                maxLength={100}
                className="ws-input"
                value={form.reference}
                onChange={(event) => setForm({ ...form, reference: event.target.value })}
              />
            </FormField>
          </fieldset>
          <Button type="submit" variant="primary" loading={state.busy}>
            {t('save')}
          </Button>
        </form>
      </DetailDrawer>
    </>
  );
}
