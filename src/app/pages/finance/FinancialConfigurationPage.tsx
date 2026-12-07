import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  configureFinancialMapping,
  configureFinancialPolicy,
  type FinancialPolicy,
} from '../../../services/financialWorkflowsService';
import {
  FinancialError,
  FinancialWorkflowNav,
  useFinancialWorkspace,
} from '../../components/erp/FinancialWorkspace';
import {
  Button,
  DataTable,
  FormField,
  LoadingSkeleton,
  PageHeader,
  Panel,
} from '../../components/erp/WorkspaceUI';

const keys = [
  'receivables',
  'payables',
  'inventory',
  'input_vat',
  'output_vat',
  'revenue',
  'bank_fees',
  'capital',
  'retained_earnings',
  'receipt_clearing',
  'customer_advances',
];
export default function FinancialConfigurationPage() {
  const { t } = useTranslation('financialWorkflows');
  const state = useFinancialWorkspace();
  const data = state.workspace;
  const [mapping, setMapping] = useState({ key: 'receivables', account: '', reason: '' });
  const [policy, setPolicy] = useState<FinancialPolicy>({
    currency_code: '',
    inventory_system: 'perpetual',
    recoverable_input_vat: false,
    aging_buckets: [30, 60, 90],
  });
  const [reason, setReason] = useState('');
  useEffect(() => {
    setPolicy(
      data?.policy || {
        currency_code: state.user?.company?.currency || '',
        inventory_system: 'perpetual',
        recoverable_input_vat: false,
        aging_buckets: [30, 60, 90],
      },
    );
  }, [data, state.company]);
  const allowed = state.canWrite && state.companyWide;
  const label = (key: string) => t(key === 'payables' ? 'payablesMapping' : key);
  async function saveMapping(event: FormEvent) {
    event.preventDefault();
    if (
      allowed &&
      (await state.execute(() =>
        configureFinancialMapping(state.company, mapping.key, mapping.account, mapping.reason),
      ))
    )
      setMapping((value) => ({ ...value, reason: '' }));
  }
  async function savePolicy(event: FormEvent) {
    event.preventDefault();
    if (
      allowed &&
      (await state.execute(() => configureFinancialPolicy(state.company, policy, reason)))
    )
      setReason('');
  }
  return (
    <section className="ws-page">
      <PageHeader
        title={t('configuration')}
        description={t('mappingHint')}
        actions={
          <Button disabled={state.busy || state.loading} onClick={() => void state.reload()}>
            {t('refresh')}
          </Button>
        }
      />
      <FinancialWorkflowNav />
      <FinancialError error={state.error} retry={() => void state.reload()} />
      {state.saved && (
        <p role="status" className="ws-inline-message ws-success">
          {t('saved')}
        </p>
      )}
      {!allowed && <p className="ws-inline-message">{t('companyOnly')}</p>}
      {state.loading && !data ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <>
          <Panel title={t('mappings')}>
            <DataTable
              rows={data?.mappings || []}
              getRowKey={(row) => row.mapping_key}
              emptyTitle={t('noRows')}
              columns={[
                { key: 'purpose', label: t('mappingKey'), render: (row) => label(row.mapping_key) },
                {
                  key: 'account',
                  label: t('account'),
                  render: (row) => {
                    const account = data?.accounts.find((value) => value.id === row.account_id);
                    return account
                      ? `${account.account_code} · ${account.account_name}`
                      : row.account_id;
                  },
                },
              ]}
            />
            {allowed && (
              <form onSubmit={saveMapping} className="mt-5 space-y-4">
                <fieldset disabled={state.busy} className="ws-form-grid">
                  <FormField label={t('mappingKey')} htmlFor="mapping-key">
                    <select
                      id="mapping-key"
                      className="ws-input"
                      value={mapping.key}
                      onChange={(event) =>
                        setMapping((value) => ({
                          ...value,
                          key: event.target.value,
                          account:
                            data?.mappings.find((row) => row.mapping_key === event.target.value)
                              ?.account_id || '',
                        }))
                      }
                    >
                      {keys.map((key) => (
                        <option key={key} value={key}>
                          {label(key)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label={t('account')} htmlFor="mapping-account">
                    <select
                      id="mapping-account"
                      className="ws-input"
                      required
                      value={mapping.account}
                      onChange={(event) => setMapping({ ...mapping, account: event.target.value })}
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
                  <FormField label={t('mappingReason')} htmlFor="mapping-reason">
                    <input
                      id="mapping-reason"
                      className="ws-input"
                      required
                      minLength={3}
                      maxLength={250}
                      value={mapping.reason}
                      onChange={(event) => setMapping({ ...mapping, reason: event.target.value })}
                    />
                  </FormField>
                </fieldset>
                <Button type="submit" variant="primary" loading={state.busy}>
                  {t('save')}
                </Button>
              </form>
            )}
          </Panel>
          <Panel title={t('policy')} description={t('policyHint')}>
            {data?.policy && (
              <p className="ws-inline-message ws-warning mb-4">{t('accountantPending')}</p>
            )}
            {allowed && (
              <form onSubmit={savePolicy} className="space-y-4">
                <fieldset disabled={state.busy} className="ws-form-grid">
                  <FormField label={t('currency')} htmlFor="policy-currency">
                    <input
                      id="policy-currency"
                      className="ws-input"
                      required
                      pattern="[A-Z]{3}"
                      maxLength={3}
                      value={policy.currency_code}
                      onChange={(event) =>
                        setPolicy({ ...policy, currency_code: event.target.value.toUpperCase() })
                      }
                    />
                  </FormField>
                  <FormField label={t('reason')} htmlFor="policy-reason">
                    <input
                      id="policy-reason"
                      className="ws-input"
                      required
                      minLength={3}
                      maxLength={250}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </FormField>
                  {[0, 1, 2].map((index) => (
                    <FormField
                      key={index}
                      label={t(`agingBucket${index + 1}`)}
                      htmlFor={`policy-aging-${index}`}
                    >
                      <input
                        id={`policy-aging-${index}`}
                        className="ws-input"
                        type="number"
                        required
                        min={index === 0 ? 1 : (policy.aging_buckets[index - 1] || 0) + 1}
                        max="3650"
                        step="1"
                        value={policy.aging_buckets[index] ?? ''}
                        onChange={(event) =>
                          setPolicy({
                            ...policy,
                            aging_buckets: policy.aging_buckets.map((value, position) =>
                              position === index ? Number(event.target.value) : value,
                            ),
                          })
                        }
                      />
                    </FormField>
                  ))}
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={policy.recoverable_input_vat}
                      onChange={(event) =>
                        setPolicy({ ...policy, recoverable_input_vat: event.target.checked })
                      }
                    />
                    {t('recoverableVat')}
                  </label>
                  <p>{t('perpetual')}</p>
                </fieldset>
                <Button type="submit" variant="primary" loading={state.busy}>
                  {t('savePolicy')}
                </Button>
              </form>
            )}
          </Panel>
        </>
      )}
    </section>
  );
}
