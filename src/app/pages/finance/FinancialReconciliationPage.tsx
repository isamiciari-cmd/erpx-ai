import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  readFinancialReconciliation,
  type FinancialReconciliation,
} from '../../../services/financialWorkflowsService';
import {
  useFinancialAuthority,
  FinancialWorkflowNav,
  FinancialError,
} from '../../components/erp/FinancialWorkspace';
import {
  Button,
  DataTable,
  FormField,
  LoadingSkeleton,
  PageHeader,
  Panel,
  StatusBadge,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';
import { downloadCsv } from '../../utils/reporting';

export default function FinancialReconciliationPage() {
  const { t } = useTranslation('financialWorkflows'),
    format = useWorkspaceFormat(),
    { company } = useFinancialAuthority();
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10)),
    [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: FinancialReconciliation }>(),
    [error, setError] = useState<unknown>();
  const key = `${company}:${asOf}`;
  useEffect(() => {
    let active = true;
    setError(undefined);
    setResult(undefined);
    if (company && asOf)
      void readFinancialReconciliation(company, asOf).then(
        (data) => {
          if (active) setResult({ key, data });
        },
        (cause) => {
          if (active) setError(cause);
        },
      );
    return () => {
      active = false;
    };
  }, [company, asOf, key, revision]);
  const rows =
    result?.key === key
      ? (['AR', 'AP', 'inventory', 'bank'] as const).map((control) => ({
          control,
          ...result.data[control],
        }))
      : [];
  return (
    <section className="ws-page">
      <PageHeader
        title={t('reconciliation')}
        description={t('reconDescription')}
        actions={<Button onClick={() => setRevision((value) => value + 1)}>{t('refresh')}</Button>}
      />
      <FinancialWorkflowNav />
      <FinancialError error={error} retry={() => setRevision((value) => value + 1)} />
      <Panel>
        <div className="ws-filterbar mb-5">
          <FormField label={t('asOf')} htmlFor="reconcile-date">
            <input
              id="reconcile-date"
              className="ws-input"
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={asOf}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </FormField>
          <Button
            disabled={!rows.length}
            onClick={() =>
              downloadCsv(
                'financial-reconciliation',
                rows.map((row) => ({
                  [t('control')]: t(row.control),
                  [t('ledgerBalance')]: row.ledger,
                  [t('subledgerBalance')]: row.subledger,
                  [t('difference')]: row.difference,
                  [t('ready')]: row.ready,
                  [t('asOf')]: asOf,
                })),
              )
            }
          >
            {t('export')}
          </Button>
        </div>
        {!result && !error ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <DataTable
            rows={rows}
            getRowKey={(row) => row.control}
            emptyTitle={t('noRows')}
            columns={[
              { key: 'control', label: t('control'), render: (row) => t(row.control) },
              {
                key: 'ledger',
                label: t('ledgerBalance'),
                render: (row) =>
                  row.ledger == null
                    ? t('pendingControl')
                    : format.money(row.ledger, result?.data.currency_code),
              },
              {
                key: 'subledger',
                label: t('subledgerBalance'),
                render: (row) =>
                  row.subledger == null
                    ? t('pendingControl')
                    : format.money(row.subledger, result?.data.currency_code),
              },
              {
                key: 'difference',
                label: t('difference'),
                render: (row) =>
                  row.difference == null
                    ? t('pendingControl')
                    : format.money(row.difference, result?.data.currency_code),
              },
              {
                key: 'ready',
                label: t('status'),
                render: (row) => (
                  <StatusBadge
                    tone={
                      !row.ready ? 'warning' : Number(row.difference) !== 0 ? 'danger' : 'success'
                    }
                  >
                    {t(row.ready ? 'ready' : 'pendingControl')}
                  </StatusBadge>
                ),
              },
            ]}
          />
        )}
      </Panel>
    </section>
  );
}
