import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  listFinancialPeriods,
  previewFinancialClose,
  setFinancialPeriod,
  type FinancialPeriod,
} from '../../../services/financialControlsService';
import {
  prepareFinancialYearClose,
  approveFinancialYearClose,
  postFinancialYearClose,
  readFinancialReconciliation,
  previewFinancialYearClose,
  type FinancialReconciliation,
  type FinancialYearClose,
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

const today = () => new Date().toISOString().slice(0, 10);
export default function FinancialPeriodsPage() {
  const { t } = useTranslation('financialWorkflows'),
    { t: f } = useTranslation('finance');
  const state = useFinancialWorkspace(),
    format = useWorkspaceFormat();
  const [periods, setPeriods] = useState<{ company: string; rows: FinancialPeriod[] }>(),
    [periodError, setPeriodError] = useState<unknown>();
  const [draft, setDraft] = useState({ start: '', end: '', locked: false, reason: '' });
  const [year, setYear] = useState({ start: '', end: '' });
  const [preview, setPreview] = useState<{
    company: string;
    period: Awaited<ReturnType<typeof previewFinancialClose>>;
    controls?: FinancialReconciliation;
  }>();
  const [selected, setSelected] = useState<FinancialYearClose>(),
    [closeControls, setCloseControls] = useState<FinancialReconciliation>();
  const [yearPreview, setYearPreview] =
    useState<Awaited<ReturnType<typeof previewFinancialYearClose>>>();
  const [action, setAction] = useState<'approve' | 'post'>(),
    [reason, setReason] = useState('');
  const requests = useRef(new Map<string, string>()),
    generation = useRef(0),
    previewGeneration = useRef(0);
  const allowed = state.canManagePeriods;
  useEffect(() => {
    let active = true;
    setPeriodError(undefined);
    if (state.company)
      void listFinancialPeriods(state.company).then(
        (rows) => {
          if (active) setPeriods({ company: state.company, rows });
        },
        (cause) => {
          if (active) setPeriodError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [state.company, state.workspace]);
  useEffect(() => {
    generation.current++;
    previewGeneration.current++;
    setSelected(undefined);
    setPreview(undefined);
    setAction(undefined);
    setPeriods(undefined);
    return () => {
      generation.current++;
      previewGeneration.current++;
    };
  }, [state.company, state.user?.id]);
  useEffect(() => {
    let active = true;
    setCloseControls(undefined);
    setYearPreview(undefined);
    if (selected)
      void previewFinancialYearClose(state.company, selected.id).then(
        (value) => {
          if (active) {
            setCloseControls(value.reconciliation);
            setYearPreview(value);
          }
        },
        (cause) => {
          if (active) state.setError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [selected, state.company, state.workspace]);
  function request(key: string) {
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
    return requests.current.get(key)!;
  }
  async function savePeriod(event: FormEvent) {
    event.preventDefault();
    if (
      allowed &&
      (await state.execute(() =>
        setFinancialPeriod(state.company, draft.start, draft.end, draft.locked, draft.reason),
      ))
    ) {
      setDraft((value) => ({ ...value, reason: '' }));
      setPreview(undefined);
    }
  }
  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (!allowed) return;
    const key = `prepare:${year.start}:${year.end}`;
    if (
      await state.execute(() =>
        prepareFinancialYearClose(state.company, year.start, year.end, request(key)),
      )
    )
      requests.current.delete(key);
  }
  async function periodPreview(period: FinancialPeriod) {
    const current = ++previewGeneration.current;
    setPreview(undefined);
    try {
      const [value, controls] = await Promise.all([
        previewFinancialClose(state.company, period.id),
        period.ends_on <= today()
          ? readFinancialReconciliation(state.company, period.ends_on)
          : Promise.resolve(undefined),
      ]);
      if (current === previewGeneration.current)
        setPreview({ company: state.company, period: value, controls });
    } catch (cause) {
      if (current === previewGeneration.current) state.setError(cause);
    }
  }
  async function perform(event: FormEvent) {
    event.preventDefault();
    if (!allowed || !selected || !action) return;
    const key = `${selected.id}:${selected.version}:${action}`;
    const work =
      action === 'approve'
        ? () => approveFinancialYearClose(state.company, selected, reason)
        : () => postFinancialYearClose(state.company, selected, request(key));
    if (await state.execute(work)) {
      requests.current.delete(key);
      setSelected(undefined);
      setAction(undefined);
    }
  }
  const controlRows = (value?: FinancialReconciliation) =>
    value
      ? (['AR', 'AP', 'inventory', 'bank'] as const).map((control) => ({
          control,
          ...value[control],
        }))
      : [];
  const controlColumns = [
    {
      key: 'name',
      label: t('control'),
      render: (row: ReturnType<typeof controlRows>[number]) => t(row.control),
    },
    {
      key: 'difference',
      label: t('difference'),
      render: (row: ReturnType<typeof controlRows>[number]) =>
        row.difference == null ? t('pendingControl') : format.money(row.difference),
    },
    {
      key: 'ready',
      label: t('status'),
      render: (row: ReturnType<typeof controlRows>[number]) => (
        <StatusBadge
          tone={!row.ready ? 'warning' : Number(row.difference) !== 0 ? 'danger' : 'success'}
        >
          {t(row.ready ? 'ready' : 'pendingControl')}
        </StatusBadge>
      ),
    },
  ];
  return (
    <section className="ws-page">
      <PageHeader
        title={t('periods')}
        description={t('periodDescription')}
        actions={
          <Button onClick={() => void state.reload()} disabled={state.busy || state.loading}>
            {t('refresh')}
          </Button>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError error={state.error || periodError} retry={() => void state.reload()} />
      {state.saved && (
        <p className="ws-inline-message ws-success" role="status">
          {t('saved')}
        </p>
      )}
      {!allowed && <p className="ws-inline-message">{t('companyOnly')}</p>}
      {allowed && (
        <Panel title={f('common.periodControls')}>
          <form onSubmit={savePeriod} className="space-y-4">
            <fieldset disabled={state.busy} className="ws-form-grid">
              <FormField htmlFor="period-start" label={t('from')}>
                <input
                  id="period-start"
                  className="ws-input"
                  type="date"
                  required
                  value={draft.start}
                  onChange={(event) => setDraft({ ...draft, start: event.target.value })}
                />
              </FormField>
              <FormField htmlFor="period-end" label={t('to')}>
                <input
                  id="period-end"
                  className="ws-input"
                  type="date"
                  required
                  min={draft.start}
                  value={draft.end}
                  onChange={(event) => setDraft({ ...draft, end: event.target.value })}
                />
              </FormField>
              <FormField htmlFor="period-reason" label={t('reason')}>
                <input
                  id="period-reason"
                  className="ws-input"
                  required
                  minLength={3}
                  maxLength={250}
                  value={draft.reason}
                  onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
                />
              </FormField>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.locked}
                  onChange={(event) => setDraft({ ...draft, locked: event.target.checked })}
                />
                {f('common.periodLocked')}
              </label>
            </fieldset>
            <Button type="submit" variant="primary" loading={state.busy}>
              {t('save')}
            </Button>
          </form>
        </Panel>
      )}
      <Panel title={f('common.periodControls')}>
        {periods?.company === state.company ? (
          <DataTable
            rows={periods.rows}
            getRowKey={(row) => row.id}
            emptyTitle={t('noRows')}
            columns={[
              { key: 'start', label: t('from'), render: (row) => format.date(row.starts_on) },
              { key: 'end', label: t('to'), render: (row) => format.date(row.ends_on) },
              {
                key: 'status',
                label: t('status'),
                render: (row) => (
                  <button
                    type="button"
                    disabled={!allowed}
                    onClick={() =>
                      setDraft({
                        start: row.starts_on,
                        end: row.ends_on,
                        locked: row.locked,
                        reason: '',
                      })
                    }
                  >
                    {f(row.locked ? 'common.periodLocked' : 'common.periodOpen')}
                  </button>
                ),
              },
              {
                key: 'preview',
                label: f('common.closePreview'),
                render: (row) =>
                  state.companyWide && (
                    <Button onClick={() => void periodPreview(row)}>
                      {f('common.closePreview')}
                    </Button>
                  ),
              },
            ]}
          />
        ) : (
          !periodError && <LoadingSkeleton rows={3} />
        )}
      </Panel>
      {preview?.company === state.company && (
        <Panel title={f('common.closePreview')}>
          <div className="mb-4 flex flex-wrap gap-5">
            <p>
              {f('common.pendingJournals')}: {format.number(preview.period.pending)}
            </p>
            <p>
              {f('common.imbalancedJournals')}: {format.number(preview.period.imbalanced)}
            </p>
          </div>
          {preview.controls ? (
            <DataTable
              rows={controlRows(preview.controls)}
              getRowKey={(row) => row.control}
              columns={controlColumns}
            />
          ) : (
            <p className="ws-inline-message ws-warning">{t('pendingControl')}</p>
          )}
        </Panel>
      )}
      <Panel title={t('yearClose')} description={t('closeHint')}>
        {allowed && (
          <form onSubmit={prepare} className="mb-5 space-y-4">
            <p className="ws-muted text-sm">{t('fiscalYearHint')}</p>
            <fieldset disabled={state.busy} className="ws-form-grid">
              <FormField label={t('from')} htmlFor="year-start">
                <input
                  id="year-start"
                  className="ws-input"
                  type="date"
                  required
                  max={today()}
                  value={year.start}
                  onChange={(event) => setYear({ ...year, start: event.target.value })}
                />
              </FormField>
              <FormField label={t('to')} htmlFor="year-end">
                <input
                  id="year-end"
                  className="ws-input"
                  type="date"
                  required
                  min={year.start}
                  max={today()}
                  value={year.end}
                  onChange={(event) => setYear({ ...year, end: event.target.value })}
                />
              </FormField>
            </fieldset>
            <Button type="submit" variant="primary" loading={state.busy}>
              {t('prepareClose')}
            </Button>
          </form>
        )}
        <DataTable
          rows={state.workspace?.closes || []}
          getRowKey={(row) => row.id}
          emptyTitle={t('noRows')}
          columns={[
            { key: 'start', label: t('from'), render: (row) => format.date(row.starts_on) },
            { key: 'end', label: t('to'), render: (row) => format.date(row.ends_on) },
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
            {
              key: 'view',
              label: t('actions'),
              render: (row) => (
                <Button
                  onClick={() => {
                    setSelected(row);
                    setAction(undefined);
                    setReason('');
                  }}
                >
                  {t('details')}
                </Button>
              ),
            },
          ]}
        />
      </Panel>
      <DetailDrawer
        open={!!selected}
        onClose={() => {
          if (!state.busy) {
            setSelected(undefined);
            setAction(undefined);
          }
        }}
        title={t('yearClose')}
        description={t('closeHint')}
        wide
        footer={
          allowed &&
          selected && (
            <>
              {selected.status === 'draft' && (
                <Button
                  disabled={state.busy || selected.created_by === state.user?.id}
                  onClick={() => setAction('approve')}
                >
                  {t('approveClose')}
                </Button>
              )}
              {selected.status === 'approved' && (
                <Button variant="primary" disabled={state.busy} onClick={() => setAction('post')}>
                  {t('postClose')}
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
            <p>
              {format.date(selected.starts_on)} — {format.date(selected.ends_on)}
            </p>
            <FinancialError error={state.error} />
            {yearPreview && (
              <Panel title={t('financialPreview')}>
                <p>
                  {t('periodResult')}: {format.money(yearPreview.period_result)}
                </p>
                <p>
                  {f('common.pendingJournals')}: {format.number(yearPreview.pending)}
                </p>
                <p>
                  {f('common.imbalancedJournals')}: {format.number(yearPreview.imbalanced)}
                </p>
                <p className="ws-muted">{t('accountantPending')}</p>
                {selected.status === 'approved' && !yearPreview.unchanged_since_review && (
                  <p className="ws-inline-message ws-warning">{t('conflictError')}</p>
                )}
              </Panel>
            )}
            {closeControls ? (
              <DataTable
                rows={controlRows(closeControls)}
                getRowKey={(row) => row.control}
                columns={controlColumns}
              />
            ) : (
              <LoadingSkeleton rows={4} />
            )}
            {selected.journal_id && (
              <p className="ws-muted break-all">
                {t('journal')}: <bdi>{selected.journal_id}</bdi>
              </p>
            )}
            {action && (
              <form onSubmit={perform} className="space-y-4 rounded-xl border p-4">
                <p className="ws-muted">{t('reviewEvidence')}</p>
                {action === 'approve' && (
                  <FormField label={t('reason')} htmlFor="close-reason">
                    <input
                      id="close-reason"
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
                <Button type="submit" loading={state.busy} variant="primary">
                  {t(action === 'approve' ? 'approveClose' : 'postClose')}
                </Button>
              </form>
            )}
          </div>
        )}
      </DetailDrawer>
    </section>
  );
}
