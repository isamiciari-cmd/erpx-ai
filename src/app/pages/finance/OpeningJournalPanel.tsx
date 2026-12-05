import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { listBusinessAccounts } from '../../../services/businessRecordsService';
import { toMinorUnits } from '../../../services/businessRules';
import {
  parseOpeningCsv,
  prepareOpeningJournal,
  type OpeningRow,
} from '../../../services/financialControlsService';
import {
  prepareFinancialOpening,
  type FinancialOpeningSchedule,
  type FinancialWorkspace,
} from '../../../services/financialWorkflowsService';
import OpeningScheduleEditor from './OpeningScheduleEditor';
import {
  Button,
  DataTable,
  ErrorState,
  FormField,
  Panel,
  useWorkspaceFormat,
} from '../../components/erp/WorkspaceUI';

export default function OpeningJournalPanel({
  company,
  onSaved,
  workspace,
}: {
  company: string;
  onSaved?: () => void;
  workspace?: FinancialWorkspace;
}) {
  const { t } = useTranslation('finance');
  const format = useWorkspaceFormat();
  const [date, setDate] = useState('');
  const [preview, setPreview] = useState<{ request: string; rows: OpeningRow[] }>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [schedules, setSchedules] = useState<FinancialOpeningSchedule[]>([]);
  return (
    <Panel title={t('common.openingImport')}>
      <p className="mb-3" dir="ltr">
        account_code,debit,credit
      </p>
      <FormField htmlFor="opening-date" label={t('common.date')}>
        <input
          id="opening-date"
          className="ws-input"
          type="date"
          value={date}
          disabled={busy || saved}
          onChange={(event) => setDate(event.target.value)}
        />
      </FormField>
      <FormField htmlFor="opening-csv" label={t('common.openingImport')}>
        <input
          id="opening-csv"
          className="ws-input"
          type="file"
          accept=".csv,text/csv"
          disabled={busy || saved}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            setPreview(undefined);
            setError(false);
            if (!file) return;
            setBusy(true);
            try {
              if (file.size > 100_000) throw new Error('File too large.');
              const rows = parseOpeningCsv(await file.text());
              const net = rows.reduce(
                (sum, row) => sum + toMinorUnits(row.debit) - toMinorUnits(row.credit),
                0,
              );
              if (net !== 0) throw new Error('Unbalanced opening CSV.');
              setPreview({ request: crypto.randomUUID(), rows });
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }}
        />
      </FormField>
      {error && <ErrorState message={t('common.openingError')} />}
      {workspace && (
        <OpeningScheduleEditor
          workspace={workspace}
          rows={schedules}
          onChange={setSchedules}
          date={date}
          disabled={busy || saved}
        />
      )}
      {preview && (
        <DataTable
          rows={preview.rows.map((row, index) => ({ ...row, index }))}
          getRowKey={(row) => String(row.index)}
          caption={t('common.openingImport')}
          emptyTitle={t('ledger.empty')}
          columns={[
            { key: 'code', label: t('accounts.code'), render: (row) => <bdi>{row.code}</bdi> },
            { key: 'debit', label: t('common.debit'), render: (row) => format.money(row.debit) },
            { key: 'credit', label: t('common.credit'), render: (row) => format.money(row.credit) },
          ]}
        />
      )}
      {saved ? (
        <Link className="underline" to="/finance/journal-entries">
          {t('ledger.journalEntries')}
        </Link>
      ) : (
        <Button
          disabled={!preview || !date || busy}
          loading={busy}
          onClick={async () => {
            if (!preview || !date || busy) return;
            setBusy(true);
            setError(false);
            try {
              const accounts = new Map(
                (await listBusinessAccounts(company)).map((account) => [
                  account.account_code,
                  account.id,
                ]),
              );
              const lines = preview.rows.map((row) => {
                const account_id = accounts.get(row.code);
                if (!account_id) throw new Error('Account is unavailable.');
                return { account_id, debit: row.debit, credit: row.credit };
              });
              if (workspace)
                await prepareFinancialOpening(company, date, preview.request, lines, schedules);
              else await prepareOpeningJournal(company, date, preview.request, lines);
              setSaved(true);
              onSaved?.();
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('common.openingDraft')}
        </Button>
      )}
    </Panel>
  );
}
