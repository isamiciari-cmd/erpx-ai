BEGIN;

-- Authenticated RLS policies and business RPCs still need this helper.
REVOKE EXECUTE ON FUNCTION public.business_can_access(uuid, text, boolean)
  FROM PUBLIC, anon;

-- Existing triggers invoke these routines through PostgreSQL.
REVOKE EXECUTE ON FUNCTION public.erpx_guard_user_security_fields(),
  public.trg_payment_recalculate_invoice()
  FROM PUBLIC, anon, authenticated;

-- The hosted event trigger is absent from the canonical local schema.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable()
      FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- Trusted writers bypass RLS. Remove unconditional client INSERT policies.
REVOKE INSERT ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "System can create notifications" ON public.notifications;
DROP POLICY IF EXISTS "System can insert audit logs" ON public.audit_logs;

COMMIT;
