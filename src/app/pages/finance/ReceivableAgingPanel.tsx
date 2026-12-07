import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { listReceivableAging, previewReceivableControl, type ReceivableAge, type ReceivableControl } from '../../../services/financialControlsService';
import { DataTable, ErrorState, FormField, LoadingSkeleton, Panel, useWorkspaceFormat } from '../../components/erp/WorkspaceUI';

export default function ReceivableAgingPanel({ company }: {company:string}) {
  const { t }=useTranslation('finance');
  const format=useWorkspaceFormat();
  const today=new Date().toISOString().slice(0,10);
  const [date,setDate]=useState(today);
  const [result,setResult]=useState<{key:string;rows?:ReceivableAge[];control?:ReceivableControl}>();
  const key=company+':'+date;
  useEffect(()=>{
    if (!company || !date) return;
    let cancelled=false;
    void Promise.all([listReceivableAging(company,date),previewReceivableControl(company,date)]).then(
      ([rows,control])=>{if (!cancelled) setResult({key,rows,control});},
      ()=>{if (!cancelled) setResult({key});},
    );
    return ()=>{cancelled=true;};
  },[company,date,key]);
  return <Panel title={t('common.aging')}>
    <FormField htmlFor="aging-date" label={t('common.asOf')}>
      <input id="aging-date" className="ws-input" type="date" value={date} max={today} onChange={event=>setDate(event.target.value)}/>
    </FormField>
    {result?.key===key && result.control && <dl className="my-4 grid gap-3 sm:grid-cols-3">
      <div><dt>{t('ledger.ledger')}</dt><dd>{format.money(result.control.ledger)}</dd></div>
      <div><dt>{t('common.aging')}</dt><dd>{format.money(result.control.subledger)}</dd></div>
      <div><dt>{t('common.reconDifference')}</dt><dd>{format.money(result.control.difference)}</dd></div>
    </dl>}
    {date && (result?.key !== key ? <LoadingSkeleton rows={3}/> : !result.rows ?
      <ErrorState message={t('common.operationError')}/> :
      <DataTable rows={result.rows} getRowKey={row=>row.invoice_id} caption={t('common.aging')}
        emptyTitle={t('ledger.empty')} columns={[
          {key:'invoice',label:t('ledger.receivables'),render:row=><Link className="underline" to={'/finance/invoicing?invoice='+encodeURIComponent(row.invoice_id)}><bdi>{row.invoice_number}</bdi></Link>},
          {key:'due',label:t('common.date'),render:row=>format.date(row.due_date)},
          {key:'days',label:t('common.overdueDays'),render:row=>format.number(row.overdue_days)},
          {key:'balance',label:t('common.outstanding'),render:row=>format.money(row.outstanding,row.currency_code)},
        ]}/>)}
  </Panel>;
}
