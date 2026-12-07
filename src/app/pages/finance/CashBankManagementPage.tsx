import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  saveBankAccount,
  importBankStatement,
  matchBankStatementLine,
  unmatchBankStatementLine,
  postBankFee,
  approveBankReconciliation,
  parseBankStatementCsv,
  type BankAccount,
  type BankImportRow,
  type BankStatementLine,
} from '../../../services/financialWorkflowsService';
import { toMinorUnits } from '../../../services/businessRules';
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
  StatusBadge,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import BusinessLedgerPage from '../../components/erp/BusinessLedgerPage';

const today = () => new Date().toISOString().slice(0, 10);
const remaining = (row: { amount: number; matched_amount: number }) =>
  (toMinorUnits(row.amount) - toMinorUnits(row.matched_amount)) / 100;
export default function CashBankManagementPage() {
  const { t } = useTranslation('financialWorkflows');
  const state = useFinancialWorkspace(),
    format = useWorkspaceFormat(),
    data = state.workspace;
  const [mode, setMode] = useState<'bank' | 'ledger'>('bank');
  const [bankFilter, setBankFilter] = useState('');
  const [bankOpen, setBankOpen] = useState(false),
    [bankForm, setBankForm] = useState({
      id: '',
      name: '',
      account: '',
      currency: '',
      branch: null as string | null,
    });
  const [importOpen, setImportOpen] = useState(false),
    [importForm, setImportForm] = useState({
      bank: '',
      start: today(),
      end: today(),
      opening: '',
      closing: '',
    });
  const [importRows, setImportRows] = useState<BankImportRow[]>([]),
    [importError, setImportError] = useState<unknown>();
  const importRequest = useRef('');
  const [statementId, setStatementId] = useState(''),
    [statementOpen, setStatementOpen] = useState(false);
  const [matching, setMatching] = useState<BankStatementLine>(),
    [allocations, setAllocations] = useState<Record<string, string>>({});
  const matchRequest = useRef('');
  const [action, setAction] = useState<{ kind: 'fee' | 'unmatch' | 'approve'; id: string }>(),
    [reason, setReason] = useState('');
  const requests = useRef(new Map<string, string>());
  useEffect(() => {
    setBankOpen(false);
    setImportOpen(false);
    setMatching(undefined);
    setAction(undefined);
    setStatementId('');
    setStatementOpen(false);
    setBankFilter('');
  }, [state.company, state.user?.id]);
  const statement = data?.statements.find((row) => row.id === statementId);
  const bank = data?.bank_accounts.find((row) => row.id === statement?.bank_account_id);
  const statementLines =
    data?.statement_lines.filter((row) => row.statement_id === statementId) || [];
  const editable =
    !!statement && !['approved', 'reconciled', 'closed', 'posted'].includes(statement.status);
  const title = (kind: 'fee' | 'unmatch' | 'approve') =>
    t(kind === 'fee' ? 'bankFee' : kind === 'unmatch' ? 'unmatch' : 'approveReconciliation');
  function startBank(existing?: BankAccount) {
    setBankForm(
      existing
        ? {
            id: existing.id,
            name: existing.name,
            account: existing.account_id,
            currency: existing.currency_code,
            branch: existing.branch_id,
          }
        : {
            id: '',
            name: '',
            account: '',
            currency: state.user?.company?.currency || '',
            branch: state.user?.branch_id || null,
          },
    );
    setBankOpen(true);
  }
  async function saveBank(event: FormEvent) {
    event.preventDefault();
    if (state.canWrite && (await state.execute(() => saveBankAccount(state.company, bankForm))))
      setBankOpen(false);
  }
  function startImport() {
    setImportForm({ bank: bankFilter, start: today(), end: today(), opening: '', closing: '' });
    setImportRows([]);
    setImportError(undefined);
    importRequest.current = crypto.randomUUID();
    setImportOpen(true);
  }
  async function importStatement(event: FormEvent) {
    event.preventDefault();
    if (
      state.canWrite &&
      (await state.execute(() =>
        importBankStatement(
          state.company,
          importForm.bank,
          importForm.start,
          importForm.end,
          importForm.opening,
          importForm.closing,
          importRows,
          importRequest.current,
        ),
      ))
    )
      setImportOpen(false);
  }
  function startMatch(row: BankStatementLine) {
    setStatementOpen(false);
    setMatching(row);
    setAllocations({});
    matchRequest.current = crypto.randomUUID();
  }
  async function match(event: FormEvent) {
    event.preventDefault();
    if (!matching || !state.canWrite) return;
    const rows = Object.entries(allocations)
      .filter(([, value]) => value !== '' && Number(value) !== 0)
      .map(([journal_line_id, amount]) => ({ journal_line_id, amount }));
    if (
      await state.execute(() =>
        matchBankStatementLine(state.company, matching.id, rows, matchRequest.current),
      )
    ) {
      setMatching(undefined);
      setStatementOpen(true);
    }
  }
  function startAction(kind: 'fee' | 'unmatch' | 'approve', id: string) {
    setReason('');
    setAction({ kind, id });
  }
  async function perform(event: FormEvent) {
    event.preventDefault();
    if (!action || !state.canWrite) return;
    const key = `${action.kind}:${action.id}`;
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
    const work =
      action.kind === 'fee'
        ? () => postBankFee(state.company, action.id, requests.current.get(key)!)
        : action.kind === 'unmatch'
          ? () => unmatchBankStatementLine(state.company, action.id, reason)
          : () => approveBankReconciliation(state.company, action.id, reason);
    if (await state.execute(work)) {
      requests.current.delete(key);
      setAction(undefined);
    }
  }
  if (mode === 'ledger')
    return (
      <section className="ws-page">
        <FinancialWorkflowNav />
        <Button onClick={() => setMode('bank')}>{t('bank')}</Button>
        <BusinessLedgerPage mode="cash" />
      </section>
    );
  return (
    <section className="ws-page">
      <PageHeader
        title={t('bank')}
        description={t('bankDescription')}
        actions={
          <>
            <Button onClick={() => setMode('ledger')}>{t('cashLedger')}</Button>
            <Button disabled={state.busy || state.loading} onClick={() => void state.reload()}>
              {t('refresh')}
            </Button>
            {state.canWrite && (
              <>
                <Button disabled={!data || state.busy} onClick={() => startBank()}>
                  {t('newBank')}
                </Button>
                <Button variant="primary" disabled={!data || state.busy} onClick={startImport}>
                  {t('importStatement')}
                </Button>
              </>
            )}
          </>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError error={state.error} retry={() => void state.reload()} />
      {state.saved && (
        <p className="ws-inline-message ws-success" role="status">
          {t('saved')}
        </p>
      )}
      {!state.canWrite && <p className="ws-inline-message">{t('readOnly')}</p>}
      {state.loading && !data ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <>
          <Panel title={t('bankAccounts')}>
            <DataTable
              rows={data?.bank_accounts || []}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                { key: 'name', label: t('name'), render: (row) => row.name },
                {
                  key: 'account',
                  label: t('account'),
                  render: (row) => {
                    const value = data?.accounts.find((account) => account.id === row.account_id);
                    return value ? `${value.account_code} · ${value.account_name}` : row.account_id;
                  },
                },
                { key: 'currency', label: t('currency'), render: (row) => row.currency_code },
                {
                  key: 'edit',
                  label: t('actions'),
                  render: (row) =>
                    state.canWrite && <Button onClick={() => startBank(row)}>{t('edit')}</Button>,
                },
              ]}
            />
          </Panel>
          <Panel
            title={t('statements')}
            actions={
              <FormField label={t('bankAccount')} htmlFor="bank-filter">
                <select
                  id="bank-filter"
                  className="ws-input"
                  value={bankFilter}
                  onChange={(event) => setBankFilter(event.target.value)}
                >
                  <option value="">{t('all')}</option>
                  {data?.bank_accounts.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </FormField>
            }
          >
            <DataTable
              rows={(data?.statements || []).filter(
                (row) => !bankFilter || row.bank_account_id === bankFilter,
              )}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'bank',
                  label: t('bankAccount'),
                  render: (row) =>
                    data?.bank_accounts.find((account) => account.id === row.bank_account_id)
                      ?.name || row.bank_account_id,
                },
                { key: 'start', label: t('from'), render: (row) => format.date(row.starts_on) },
                { key: 'end', label: t('to'), render: (row) => format.date(row.ends_on) },
                {
                  key: 'opening',
                  label: t('openingBalance'),
                  render: (row) =>
                    format.money(
                      row.opening_balance,
                      data?.bank_accounts.find((account) => account.id === row.bank_account_id)
                        ?.currency_code,
                    ),
                },
                {
                  key: 'closing',
                  label: t('closingBalance'),
                  render: (row) =>
                    format.money(
                      row.closing_balance,
                      data?.bank_accounts.find((account) => account.id === row.bank_account_id)
                        ?.currency_code,
                    ),
                },
                {
                  key: 'status',
                  label: t('status'),
                  render: (row) => (
                    <StatusBadge status={row.status}>
                      {t(row.status, { defaultValue: row.status })}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'view',
                  label: t('actions'),
                  render: (row) => (
                    <Button
                      onClick={() => {
                        setStatementId(row.id);
                        setStatementOpen(true);
                      }}
                    >
                      {t('details')}
                    </Button>
                  ),
                },
              ]}
            />
          </Panel>
        </>
      )}
      <DetailDrawer
        open={bankOpen}
        onClose={() => {
          if (!state.busy) setBankOpen(false);
        }}
        title={t('newBank')}
        description={t('bankHint')}
        footer={
          <>
            <Button disabled={state.busy} onClick={() => setBankOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" form="bank-account-form" variant="primary" loading={state.busy}>
              {t('save')}
            </Button>
          </>
        }
      >
        <form id="bank-account-form" onSubmit={saveBank} className="space-y-4">
          <FinancialError error={state.error} />
          <fieldset disabled={state.busy} className="space-y-4">
            <FormField label={t('name')} htmlFor="bank-name">
              <input
                id="bank-name"
                className="ws-input"
                required
                maxLength={150}
                value={bankForm.name}
                onChange={(event) => setBankForm({ ...bankForm, name: event.target.value })}
              />
            </FormField>
            <FormField label={t('account')} htmlFor="bank-gl-account">
              <select
                id="bank-gl-account"
                className="ws-input"
                required
                value={bankForm.account}
                onChange={(event) => setBankForm({ ...bankForm, account: event.target.value })}
              >
                <option value="">{t('noSelection')}</option>
                {data?.accounts
                  .filter((row) => row.is_active && row.is_posting)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.account_code} · {row.account_name}
                    </option>
                  ))}
              </select>
            </FormField>
            <FormField label={t('currency')} htmlFor="bank-currency">
              <input
                id="bank-currency"
                className="ws-input"
                pattern="[A-Z]{3}"
                required
                maxLength={3}
                value={bankForm.currency}
                onChange={(event) =>
                  setBankForm({ ...bankForm, currency: event.target.value.toUpperCase() })
                }
              />
            </FormField>
          </fieldset>
        </form>
      </DetailDrawer>
      <DetailDrawer
        open={importOpen}
        onClose={() => {
          if (!state.busy) setImportOpen(false);
        }}
        title={t('importStatement')}
        description={t('csvColumns')}
        wide
        footer={
          <>
            <Button disabled={state.busy} onClick={() => setImportOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              form="bank-import-form"
              variant="primary"
              loading={state.busy}
              disabled={!importRows.length}
            >
              {t('import')}
            </Button>
          </>
        }
      >
        <form id="bank-import-form" onSubmit={importStatement} className="space-y-5">
          <FinancialError error={state.error || importError} />
          <fieldset disabled={state.busy} className="ws-form-grid">
            <FormField label={t('bankAccount')} htmlFor="import-bank">
              <select
                id="import-bank"
                className="ws-input"
                required
                value={importForm.bank}
                onChange={(event) => setImportForm({ ...importForm, bank: event.target.value })}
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
            <FormField label={t('from')} htmlFor="import-start">
              <input
                id="import-start"
                className="ws-input"
                type="date"
                required
                max={today()}
                value={importForm.start}
                onChange={(event) => setImportForm({ ...importForm, start: event.target.value })}
              />
            </FormField>
            <FormField label={t('to')} htmlFor="import-end">
              <input
                id="import-end"
                className="ws-input"
                type="date"
                required
                min={importForm.start}
                max={today()}
                value={importForm.end}
                onChange={(event) => setImportForm({ ...importForm, end: event.target.value })}
              />
            </FormField>
            {(['opening', 'closing'] as const).map((field) => (
              <FormField
                key={field}
                label={t(field === 'opening' ? 'openingBalance' : 'closingBalance')}
                htmlFor={`import-${field}`}
              >
                <input
                  id={`import-${field}`}
                  className="ws-input"
                  required
                  type="number"
                  step="0.01"
                  value={importForm[field]}
                  onChange={(event) =>
                    setImportForm({ ...importForm, [field]: event.target.value })
                  }
                />
              </FormField>
            ))}
            <FormField label={t('csvFile')} htmlFor="bank-csv">
              <input
                id="bank-csv"
                className="ws-input"
                type="file"
                accept=".csv,text/csv"
                onChange={async (event) => {
                  setImportRows([]);
                  setImportError(undefined);
                  const file = event.target.files?.[0];
                  if (!file) return;
                  try {
                    if (file.size > 500000) throw new Error();
                    setImportRows(parseBankStatementCsv(await file.text()));
                  } catch (cause) {
                    setImportError(cause);
                  }
                }}
              />
            </FormField>
          </fieldset>
          <DataTable
            rows={importRows}
            getRowKey={(row) => row.external_id}
            emptyTitle={t('preview')}
            columns={[
              { key: 'reference', label: t('externalId'), render: (row) => row.external_id },
              { key: 'date', label: t('bookedOn'), render: (row) => format.date(row.booked_on) },
              { key: 'description', label: t('description'), render: (row) => row.description },
              {
                key: 'amount',
                label: t('amount'),
                render: (row) =>
                  format.money(
                    row.amount,
                    data?.bank_accounts.find((account) => account.id === importForm.bank)
                      ?.currency_code,
                  ),
              },
            ]}
          />
        </form>
      </DetailDrawer>
      <DetailDrawer
        open={statementOpen && !!statement}
        onClose={() => {
          if (!state.busy) setStatementOpen(false);
        }}
        title={bank?.name || t('statements')}
        description={t('reconciliationHint')}
        wide
        footer={
          editable &&
          state.canWrite && (
            <Button
              variant="primary"
              disabled={state.busy}
              onClick={() => startAction('approve', statementId)}
            >
              {t('approveReconciliation')}
            </Button>
          )
        }
      >
        {statement && (
          <div className="space-y-4">
            <StatusBadge status={statement.status}>
              {t(statement.status, { defaultValue: statement.status })}
            </StatusBadge>
            <p>
              {format.date(statement.starts_on)} — {format.date(statement.ends_on)}
            </p>
            <p>
              {t('openingBalance')}: {format.money(statement.opening_balance, bank?.currency_code)}{' '}
              · {t('closingBalance')}:{' '}
              {format.money(statement.closing_balance, bank?.currency_code)}
            </p>
            <DataTable
              rows={statementLines}
              getRowKey={(row) => row.id}
              emptyTitle={t('noRows')}
              columns={[
                { key: 'date', label: t('bookedOn'), render: (row) => format.date(row.booked_on) },
                {
                  key: 'reference',
                  label: t('externalId'),
                  render: (row) => <span title={row.description}>{row.external_id}</span>,
                },
                {
                  key: 'amount',
                  label: t('amount'),
                  render: (row) => format.money(row.amount, bank?.currency_code),
                },
                {
                  key: 'remaining',
                  label: t('remaining'),
                  render: (row) => format.money(remaining(row), bank?.currency_code),
                },
                {
                  key: 'actions',
                  label: t('actions'),
                  render: (row) =>
                    editable &&
                    state.canWrite && (
                      <div className="flex flex-wrap gap-2">
                        {remaining(row) !== 0 && (
                          <Button disabled={state.busy} onClick={() => startMatch(row)}>
                            {t('match')}
                          </Button>
                        )}
                        {Number(row.matched_amount) !== 0 && (
                          <Button
                            disabled={state.busy}
                            onClick={() => startAction('unmatch', row.id)}
                          >
                            {t('unmatch')}
                          </Button>
                        )}
                        {Number(row.amount) < 0 && Number(row.matched_amount) === 0 && (
                          <Button disabled={state.busy} onClick={() => startAction('fee', row.id)}>
                            {t('bankFee')}
                          </Button>
                        )}
                      </div>
                    ),
                },
              ]}
            />
          </div>
        )}
      </DetailDrawer>
      <DetailDrawer
        open={!!matching}
        onClose={() => {
          if (!state.busy) {
            setMatching(undefined);
            setStatementOpen(true);
          }
        }}
        title={t('match')}
        description={t('matchHint')}
        wide
        footer={
          <>
            <Button
              disabled={state.busy}
              onClick={() => {
                setMatching(undefined);
                setStatementOpen(true);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              form="bank-match-form"
              variant="primary"
              loading={state.busy}
              disabled={!Object.values(allocations).some((value) => Number(value) !== 0)}
            >
              {t('match')}
            </Button>
          </>
        }
      >
        {matching && (
          <form id="bank-match-form" onSubmit={match} className="space-y-4">
            <FinancialError error={state.error} />
            <p>
              {matching.external_id} · {matching.description} ·{' '}
              {format.money(remaining(matching), bank?.currency_code)}
            </p>
            <fieldset disabled={state.busy} className="space-y-4">
              {data?.bank_journal_lines
                .filter((row) => row.account_id === bank?.account_id && remaining(row) !== 0)
                .map((row) => (
                  <FormField
                    key={row.id}
                    label={`${row.entry_number} · ${format.date(row.entry_date)} · ${format.money(remaining(row), bank?.currency_code)}`}
                    htmlFor={`match-${row.id}`}
                  >
                    <input
                      id={`match-${row.id}`}
                      className="ws-input"
                      type="number"
                      step="0.01"
                      value={allocations[row.id] || ''}
                      onChange={(event) =>
                        setAllocations((previous) => ({
                          ...previous,
                          [row.id]: event.target.value,
                        }))
                      }
                    />
                  </FormField>
                ))}
            </fieldset>
          </form>
        )}
      </DetailDrawer>
      <DetailDrawer
        open={!!action}
        onClose={() => {
          if (!state.busy) setAction(undefined);
        }}
        title={action ? title(action.kind) : t('actions')}
        description={t(action?.kind === 'fee' ? 'bankFeeHint' : 'reconciliationHint')}
        footer={
          <>
            <Button disabled={state.busy} onClick={() => setAction(undefined)}>
              {t('cancel')}
            </Button>
            <Button type="submit" form="bank-action-form" variant="primary" loading={state.busy}>
              {action ? title(action.kind) : t('approve')}
            </Button>
          </>
        }
      >
        <form id="bank-action-form" onSubmit={perform} className="space-y-4">
          <FinancialError error={state.error} />
          {action?.kind !== 'fee' && (
            <FormField label={t('reason')} htmlFor="bank-action-reason">
              <input
                id="bank-action-reason"
                className="ws-input"
                required
                minLength={3}
                maxLength={250}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </FormField>
          )}
        </form>
      </DetailDrawer>
    </section>
  );
}
