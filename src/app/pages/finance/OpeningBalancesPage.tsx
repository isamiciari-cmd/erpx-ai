import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  listBusinessAudit,
  listBusinessRecords,
  type BusinessAuditEvent,
  type BusinessRecord,
} from '../../../services/businessRecordsService';
import {
  approveOpeningJournal,
  postOpeningJournal,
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
  StatusBadge,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import OpeningJournalPanel from './OpeningJournalPanel';
import OpeningSettlementPanel from './OpeningSettlementPanel';

type OpeningLine = { account_id: string; debit: number | string; credit: number | string };
export default function OpeningBalancesPage() {
  const { t } = useTranslation('financialWorkflows');
  const state = useFinancialWorkspace(),
    format = useWorkspaceFormat();
  const [records, setRecords] = useState<{ company: string; rows: BusinessRecord[] }>(),
    [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState<unknown>(),
    [selected, setSelected] = useState<BusinessRecord>();
  const [events, setEvents] = useState<BusinessAuditEvent[]>([]),
    [auditError, setAuditError] = useState<unknown>();
  const [action, setAction] = useState<'approve' | 'post'>(),
    [reason, setReason] = useState('');
  const requests = useRef(new Map<string, string>());
  useEffect(() => {
    let active = true;
    setLoadError(undefined);
    if (state.company)
      void listBusinessRecords(state.company, 'finance_journal').then(
        (rows) => {
          if (active)
            setRecords({
              company: state.company,
              rows: rows.filter(
                (row) => row.data.opening_intake === true || row.data.opening_intake === 'true',
              ),
            });
        },
        (cause) => {
          if (active) setLoadError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [state.company, revision, state.workspace]);
  useEffect(() => {
    setSelected(undefined);
    setAction(undefined);
    setRecords(undefined);
  }, [state.company, state.user?.id]);
  useEffect(() => {
    let active = true;
    setEvents([]);
    setAuditError(undefined);
    if (selected)
      void listBusinessAudit(state.company, selected.id).then(
        (rows) => {
          if (active) setEvents(rows);
        },
        (cause) => {
          if (active) setAuditError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [state.company, selected]);
  const allowed = state.canWrite && state.companyWide;
  const rows = records?.company === state.company ? records.rows : [];
  async function perform(event: FormEvent) {
    event.preventDefault();
    if (!selected || !action || !allowed) return;
    const key = `${selected.id}:${selected.version}`;
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
    const work =
      action === 'approve'
        ? () => approveOpeningJournal(state.company, selected, reason)
        : () => postOpeningJournal(state.company, selected, requests.current.get(key)!);
    if (await state.execute(work)) {
      requests.current.delete(key);
      setAction(undefined);
      setSelected(undefined);
      setRevision((value) => value + 1);
    }
  }
  return (
    <section className="ws-page">
      <PageHeader
        title={t('openings')}
        description={t('openingDescription')}
        actions={
          <Button
            disabled={state.busy || state.loading}
            onClick={() => {
              setRevision((value) => value + 1);
              void state.reload();
            }}
          >
            {t('refresh')}
          </Button>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError
        error={state.error || loadError}
        retry={() => setRevision((value) => value + 1)}
      />
      {state.saved && (
        <p role="status" className="ws-inline-message ws-success">
          {t('saved')}
        </p>
      )}
      {!allowed && <p className="ws-inline-message">{t('companyOnly')}</p>}
      {allowed && state.workspace && (
        <OpeningJournalPanel
          key={state.company}
          company={state.company}
          workspace={state.workspace}
          onSaved={() => setRevision((value) => value + 1)}
        />
      )}
      {state.workspace && <OpeningSettlementPanel state={state} />}
      <Panel title={t('openings')}>
        {!records && !loadError ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <DataTable
            rows={rows}
            getRowKey={(row) => row.id}
            emptyTitle={t('noRows')}
            columns={[
              {
                key: 'reference',
                label: t('reference'),
                render: (row) => (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setSelected(row);
                      setAction(undefined);
                      setReason('');
                    }}
                  >
                    <bdi>{row.reference}</bdi>
                  </button>
                ),
              },
              { key: 'date', label: t('date'), render: (row) => format.date(row.record_date) },
              { key: 'amount', label: t('debit'), render: (row) => format.money(row.amount) },
              {
                key: 'status',
                label: t('status'),
                render: (row) => (
                  <StatusBadge status={row.status}>
                    {t(row.status, { defaultValue: row.status })}
                  </StatusBadge>
                ),
              },
              { key: 'version', label: t('version'), render: (row) => format.number(row.version) },
            ]}
          />
        )}
      </Panel>
      <DetailDrawer
        open={!!selected}
        onClose={() => {
          if (!state.busy) {
            setSelected(undefined);
            setAction(undefined);
          }
        }}
        title={selected?.reference || t('openings')}
        description={t('reviewEvidence')}
        wide
        footer={
          selected &&
          allowed && (
            <>
              {['draft', 'submitted'].includes(selected.status) && (
                <Button
                  disabled={state.busy || selected.created_by === state.user?.id}
                  onClick={() => setAction('approve')}
                >
                  {t('openingApproval')}
                </Button>
              )}
              {selected.status === 'approved' && (
                <Button disabled={state.busy} variant="primary" onClick={() => setAction('post')}>
                  {t('openingPost')}
                </Button>
              )}
            </>
          )
        }
      >
        {selected && (
          <div className="space-y-5">
            <StatusBadge status={selected.status}>
              {t(selected.status, { defaultValue: selected.status })}
            </StatusBadge>
            <p className="ws-muted break-all">
              {t('creator')}: <bdi>{selected.created_by}</bdi>
            </p>
            <DataTable
              rows={((selected.data.lines as OpeningLine[]) || []).map((row, index) => ({
                ...row,
                index,
              }))}
              getRowKey={(row) => String(row.index)}
              emptyTitle={t('noRows')}
              columns={[
                {
                  key: 'account',
                  label: t('account'),
                  render: (row) => {
                    const account = state.workspace?.accounts.find(
                      (value) => value.id === row.account_id,
                    );
                    return account
                      ? `${account.account_code} · ${account.account_name}`
                      : row.account_id;
                  },
                },
                { key: 'debit', label: t('debit'), render: (row) => format.money(row.debit) },
                { key: 'credit', label: t('credit'), render: (row) => format.money(row.credit) },
              ]}
            />
            <FinancialError error={state.error || auditError} />
            {action && (
              <form
                id="opening-action-form"
                onSubmit={perform}
                className="space-y-4 rounded-xl border p-4"
              >
                <h3 className="font-semibold">
                  {t(action === 'approve' ? 'openingApproval' : 'openingPost')}
                </h3>
                {action === 'approve' && (
                  <FormField label={t('reason')} htmlFor="opening-approval-reason">
                    <input
                      id="opening-approval-reason"
                      className="ws-input"
                      required
                      minLength={3}
                      maxLength={250}
                      value={reason}
                      disabled={state.busy}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </FormField>
                )}
                <Button type="submit" variant="primary" loading={state.busy}>
                  {t(action === 'approve' ? 'approve' : 'post')}
                </Button>
              </form>
            )}
            <Panel title={t('reviewer')}>
              <DataTable
                rows={events}
                getRowKey={(row) => row.id}
                emptyTitle={t('noRows')}
                columns={[
                  { key: 'date', label: t('date'), render: (row) => format.date(row.created_at) },
                  { key: 'action', label: t('actions'), render: (row) => row.action },
                  {
                    key: 'actor',
                    label: t('reviewer'),
                    render: (row) => <bdi>{row.actor_id}</bdi>,
                  },
                  {
                    key: 'status',
                    label: t('status'),
                    render: (row) => t(row.new_status, { defaultValue: row.new_status }),
                  },
                ]}
              />
            </Panel>
          </div>
        )}
      </DetailDrawer>
    </section>
  );
}
