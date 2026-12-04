import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../contexts/AuthContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { listFinancialPeriods, previewFinancialClose, setFinancialPeriod, type FinancialPeriod } from '../../../services/financialControlsService';
import { Button, DataTable, ErrorState, FormField, LoadingSkeleton, PageHeader, Panel, useWorkspaceFormat } from '../../components/erp/WorkspaceUI';
import OpeningJournalPanel from './OpeningJournalPanel';

export default function FinancialPeriodsPage() {
  const { user } = useAuth();
  const { t } = useTranslation('finance');
  const format=useWorkspaceFormat();
  const permissions=usePermissions();
  const company=user?.company_id ?? '';
  const canManage=!!company && !user?.branch_id && (permissions.hasPermission('finance.periods') || permissions.hasPermission('all'));
  const [result,setResult]=useState<{company:string;rows:FinancialPeriod[]}>();
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState(false);
  const [saving,setSaving]=useState(false);
  const [preview,setPreview]=useState<{company:string;result:Awaited<ReturnType<typeof previewFinancialClose>>}>();
  const [draft,setDraft]=useState({start:'',end:'',locked:false,reason:''});
  useEffect(()=>{
    let cancelled=false;
    if (company) void listFinancialPeriods(company).then(
      rows=>{if (!cancelled) setResult({company,rows});},
      ()=>{if (!cancelled) setError(true);},
    );
    return ()=>{cancelled=true;};
  },[company,revision]);
  return <section className="ws-page">
    <PageHeader title={t('common.periodControls')} />
    {error && <ErrorState message={t('common.operationError')} />}
    {canManage && <Panel title={t('common.periodControls')}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={async event=>{
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setError(false);
        try {
          await setFinancialPeriod(company,draft.start,draft.end,draft.locked,draft.reason);
          setDraft(value=>({...value,reason:''}));
          setPreview(undefined);
          setRevision(value=>value+1);
        } catch { setError(true); }
        finally {setSaving(false);}
      }}>
        <FormField htmlFor="period-start" label={t('common.from')}><input id="period-start" className="ws-input" type="date" required value={draft.start} onChange={event=>setDraft({...draft,start:event.target.value})}/></FormField>
        <FormField htmlFor="period-end" label={t('common.to')}><input id="period-end" className="ws-input" type="date" required min={draft.start} value={draft.end} onChange={event=>setDraft({...draft,end:event.target.value})}/></FormField>
        <FormField htmlFor="period-reason" label={t('common.periodReason')}><input id="period-reason" className="ws-input" required maxLength={250} value={draft.reason} onChange={event=>setDraft({...draft,reason:event.target.value})}/></FormField>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.locked} onChange={event=>setDraft({...draft,locked:event.target.checked})}/>{t('common.periodLocked')}</label>
        <Button type="submit" loading={saving}>{t('accounts.save')}</Button>
      </form>
    </Panel>}
    {canManage && <OpeningJournalPanel key={company} company={company}/>}
    {result?.company === company ? <DataTable rows={result.rows} getRowKey={row=>row.id} caption={t('common.periodControls')}
      emptyTitle={t('ledger.empty')} columns={[
        {key:'start',label:t('common.from'),render:row=>format.date(row.starts_on)},
        {key:'end',label:t('common.to'),render:row=>format.date(row.ends_on)},
        {key:'state',label:t('common.status'),render:row=><button type="button" disabled={!canManage} onClick={()=>setDraft({start:row.starts_on,end:row.ends_on,locked:row.locked,reason:''})}>{t(row.locked?'common.periodLocked':'common.periodOpen')}</button>},
        {key:'preview',label:t('common.closePreview'),render:row=>!user?.branch_id && <Button type="button" onClick={async()=>{
          setError(false);
          setPreview(undefined);
          try {setPreview({company,result:await previewFinancialClose(company,row.id)});}
          catch {setError(true);}
        }}>{t('common.closePreview')}</Button>},
      ]}/> : !error && <LoadingSkeleton rows={4}/>}
    {preview?.company===company && <Panel title={t('common.closePreview')}>
      <p>{t('common.pendingJournals')}: {format.number(preview.result.pending)}</p>
      <p>{t('common.imbalancedJournals')}: {format.number(preview.result.imbalanced)}</p>
      {preview.result.receivables && <p>{t('common.reconDifference')}: {format.money(preview.result.receivables.difference)}</p>}
      <p>{t('common.closePending')}</p>
    </Panel>}
  </section>;
}
