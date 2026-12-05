import { useTranslation } from 'react-i18next';
import type {
  FinancialOpeningSchedule,
  FinancialWorkspace,
} from '../../../services/financialWorkflowsService';
import { Button, FormField } from '../../components/erp/WorkspaceUI';
export default function OpeningScheduleEditor({
  workspace,
  rows,
  onChange,
  disabled,
  date,
}: {
  workspace: FinancialWorkspace;
  rows: FinancialOpeningSchedule[];
  onChange: (rows: FinancialOpeningSchedule[]) => void;
  disabled: boolean;
  date: string;
}) {
  const { t } = useTranslation('financialWorkflows');
  function change(index: number, values: Partial<FinancialOpeningSchedule>) {
    onChange(rows.map((row, position) => (position === index ? { ...row, ...values } : row)));
  }
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <p className="ws-muted">{t('openingSchedulesHint')}</p>
      {rows.map((row, index) => (
        <div className="ws-form-grid rounded-xl border p-4" key={index}>
          <FormField label={t('kind')} htmlFor={`schedule-kind-${index}`}>
            <select
              id={`schedule-kind-${index}`}
              className="ws-input"
              value={row.kind}
              onChange={(event) => {
                const kind = event.target.value as FinancialOpeningSchedule['kind'];
                onChange(
                  rows.map((value, position) =>
                    position === index
                      ? {
                          kind,
                          entity_id: '',
                          reference: value.reference,
                          amount: '',
                          ...(kind === 'inventory'
                            ? { warehouse_id: '', quantity: '', unit_cost: '' }
                            : { due_date: date }),
                        }
                      : value,
                  ),
                );
              }}
            >
              {(['customer', 'supplier', 'inventory'] as const).map((kind) => (
                <option key={kind} value={kind}>
                  {t(kind)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField
            label={t(row.kind === 'inventory' ? 'product' : row.kind)}
            htmlFor={`schedule-entity-${index}`}
          >
            <select
              id={`schedule-entity-${index}`}
              required
              className="ws-input"
              value={row.entity_id}
              onChange={(event) =>
                change(index, {
                  entity_id: event.target.value,
                  ...(row.kind === 'inventory'
                    ? {
                        unit_cost: String(
                          workspace.products.find((product) => product.id === event.target.value)
                            ?.cost_price ?? '',
                        ),
                      }
                    : {}),
                })
              }
            >
              <option value="">{t('noSelection')}</option>
              {(row.kind === 'inventory'
                ? workspace.products.map((value) => ({ id: value.id, name: value.product_name }))
                : row.kind === 'customer'
                  ? workspace.customers.map((value) => ({ id: value.id, name: value.company_name }))
                  : workspace.suppliers.map((value) => ({ id: value.id, name: value.company_name }))
              ).map((value) => (
                <option key={value.id} value={value.id}>
                  {value.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t('reference')} htmlFor={`schedule-ref-${index}`}>
            <input
              id={`schedule-ref-${index}`}
              required
              maxLength={100}
              className="ws-input"
              value={row.reference}
              onChange={(event) => change(index, { reference: event.target.value })}
            />
          </FormField>
          <FormField label={t('amount')} htmlFor={`schedule-amount-${index}`}>
            <input
              id={`schedule-amount-${index}`}
              type="number"
              step="0.01"
              min="0.01"
              required
              className="ws-input"
              value={row.amount}
              onChange={(event) => change(index, { amount: event.target.value })}
            />
          </FormField>
          {row.kind === 'inventory' ? (
            <>
              <FormField label={t('warehouse')} htmlFor={`schedule-wh-${index}`}>
                <select
                  id={`schedule-wh-${index}`}
                  required
                  className="ws-input"
                  value={row.warehouse_id || ''}
                  onChange={(event) => change(index, { warehouse_id: event.target.value })}
                >
                  <option value="">{t('noSelection')}</option>
                  {workspace.warehouses
                    .filter((value) => !value.branch_id)
                    .map((value) => (
                      <option key={value.id} value={value.id}>
                        {value.name}
                      </option>
                    ))}
                </select>
              </FormField>
              <FormField label={t('quantity')} htmlFor={`schedule-qty-${index}`}>
                <input
                  id={`schedule-qty-${index}`}
                  required
                  type="number"
                  min="1"
                  max="1000000"
                  step="1"
                  className="ws-input"
                  value={row.quantity || ''}
                  onChange={(event) => change(index, { quantity: event.target.value })}
                />
              </FormField>
              <FormField label={t('unitCost')} htmlFor={`schedule-cost-${index}`}>
                <input
                  id={`schedule-cost-${index}`}
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  className="ws-input"
                  value={row.unit_cost || ''}
                  onChange={(event) => change(index, { unit_cost: event.target.value })}
                />
              </FormField>
            </>
          ) : (
            <FormField label={t('due')} htmlFor={`schedule-due-${index}`}>
              <input
                id={`schedule-due-${index}`}
                required
                type="date"
                className="ws-input"
                value={row.due_date || ''}
                onChange={(event) => change(index, { due_date: event.target.value })}
              />
            </FormField>
          )}
          <Button
            type="button"
            onClick={() => onChange(rows.filter((_, position) => position !== index))}
          >
            {t('remove')}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        disabled={rows.length >= 2000}
        onClick={() =>
          onChange([
            ...rows,
            { kind: 'customer', entity_id: '', amount: '', reference: '', due_date: date },
          ])
        }
      >
        {t('addOpeningSchedule')}
      </Button>
    </fieldset>
  );
}
