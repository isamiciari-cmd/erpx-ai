import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({
  user: {
    id: 'actor',
    company_id: 'company',
    branch_id: null as string | null,
    role: { permissions: {} as Record<string, unknown> },
  },
  roles: [] as { role_name: string }[],
  permissions: [] as { permission_key: string }[],
  loading: false,
  accessError: null as Error | null,
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => fixture }));
vi.mock('../../../lib/supabase', () => ({ isDemoMode: false, supabase: {} }));
import { financialErrorKey, useFinancialAuthority } from './FinancialWorkspace';
import { FinancialWorkflowError } from '../../../services/financialWorkflowsService';
beforeEach(() => {
  fixture.user.branch_id = null;
  fixture.user.role.permissions = {};
  fixture.roles = [];
  fixture.permissions = [];
  fixture.loading = false;
  fixture.accessError = null;
});
describe('Financial presentation authority', () => {
  it('explains unavailable immutable history without exposing backend error payloads', () => {
    expect(financialErrorKey(new FinancialWorkflowError('55000'))).toBe('historicalUnavailable');
    expect(financialErrorKey(new Error('private backend details'))).toBe('operationError');
  });
  it('retains company-wide period administration from verified legacy all grants', () => {
    fixture.user.role.permissions = { all: true };
    expect(useFinancialAuthority().canManagePeriods).toBe(true);
    fixture.user.branch_id = 'branch';
    expect(useFinancialAuthority().canManagePeriods).toBe(false);
  });
  it('requires actual period authority rather than inferring it from a role label', () => {
    fixture.roles = [{ role_name: 'accountant' }];
    expect(useFinancialAuthority()).toMatchObject({ canWrite: true, canManagePeriods: false });
    fixture.permissions = [{ permission_key: 'finance.periods' }];
    expect(useFinancialAuthority().canManagePeriods).toBe(true);
  });
  it('does not turn read-only or revoked access into posting authority', () => {
    fixture.permissions = [{ permission_key: 'finance.view' }];
    expect(useFinancialAuthority().canWrite).toBe(false);
    fixture.roles = [{ role_name: 'admin' }];
    fixture.accessError = new Error('Revoked');
    expect(useFinancialAuthority().canWrite).toBe(false);
  });
});
