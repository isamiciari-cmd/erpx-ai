import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../contexts/AuthContext';
import {
  FinancialWorkflowError,
  readFinancialWorkspace,
  type FinancialWorkspace,
} from '../../../services/financialWorkflowsService';
import { ErrorState } from './WorkspaceUI';

export function FinancialWorkflowNav() {
  const { t } = useTranslation('financialWorkflows');
  const { pathname } = useLocation();
  return (
    <nav className="flex flex-wrap gap-2" aria-label={t('finance')}>
      {[
        ['AR', '/finance/accounts-receivable'],
        ['payables', '/finance/accounts-payable'],
        ['bank', '/finance/cash-bank'],
        ['openings', '/finance/opening-balances'],
        ['periods', '/finance/periods'],
        ['reconciliation', '/finance/reconciliation'],
        ['configuration', '/finance/configuration'],
      ].map(([key, path]) => (
        <Link
          key={path}
          to={path}
          className={`ws-btn ${pathname === path ? 'ws-btn-primary' : 'ws-btn-secondary'}`}
          aria-current={pathname === path ? 'page' : undefined}
        >
          {t(key)}
        </Link>
      ))}
    </nav>
  );
}
export function financialErrorKey(error: unknown) {
  if (!(error instanceof FinancialWorkflowError)) return 'operationError';
  if (error.code === '42501' || error.code === 'company') return 'permissionError';
  if (error.code === '40001') return 'conflictError';
  if (error.code === '55000') return 'historicalUnavailable';
  if (['42P01', 'PGRST202', 'PGRST205'].includes(error.code)) return 'setupError';
  if (error.code === 'csv') return 'csvError';
  if (error.code === 'allocations') return 'allocationsError';
  if (['22023', '23514', '23505'].includes(error.code)) return 'validationError';
  return 'operationError';
}
export function FinancialError({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useTranslation('financialWorkflows');
  return error ? <ErrorState message={t(financialErrorKey(error))} onRetry={retry} /> : null;
}
export function useFinancialAuthority() {
  const { user, roles, permissions, loading, accessError } = useAuth();
  const ready = !!user && !loading && !accessError;
  const roleAllowed = roles.some((role) =>
    [
      'owner',
      'developer',
      'super_admin',
      'admin',
      'manager',
      'accountant',
      'finance_manager',
    ].includes(role.role_name),
  );
  const roleGrants = user?.role?.permissions as Record<string, unknown> | undefined;
  const all = roleGrants?.all === true || roleGrants?.['*'] === true;
  const granted = (keys: string[]) =>
    permissions.some((permission) => keys.includes(permission.permission_key));
  return {
    user,
    company: user?.company_id || '',
    canWrite:
      ready &&
      (roleAllowed ||
        all ||
        granted(['finance', 'finance.write', 'finance.create', 'finance_journal'])),
    companyWide: ready && !user?.branch_id,
    canManagePeriods: ready && !user?.branch_id && (all || granted(['finance.periods'])),
  };
}
export function useFinancialWorkspace() {
  const authority = useFinancialAuthority();
  const { company } = authority;
  const [workspace, setWorkspace] = useState<FinancialWorkspace>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const readVersion = useRef(0),
    scope = useRef(0),
    lock = useRef(false);
  const reload = useCallback(async () => {
    const version = ++readVersion.current;
    if (!company) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await readFinancialWorkspace(company);
      if (version === readVersion.current) {
        setWorkspace(result);
        setError(undefined);
      }
    } catch (cause) {
      if (version === readVersion.current) setError(cause);
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  }, [company]);
  useEffect(() => {
    scope.current++;
    setWorkspace(undefined);
    setError(undefined);
    setSaved(false);
    void reload();
    return () => {
      scope.current++;
      readVersion.current++;
    };
  }, [reload, authority.user?.id]);
  async function execute(work: () => Promise<unknown>): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setSaved(false);
    setError(undefined);
    const current = scope.current;
    try {
      await work();
      if (current !== scope.current) return false;
      await reload();
      if (current !== scope.current) return false;
      setSaved(true);
      return true;
    } catch (cause) {
      if (current === scope.current) setError(cause);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { ...authority, workspace, loading, busy, error, saved, reload, execute, setError };
}
