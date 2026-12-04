BEGIN;

CREATE SCHEMA IF NOT EXISTS erpx_private;
REVOKE ALL ON SCHEMA erpx_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA erpx_private TO authenticated;

ALTER TABLE public.chart_of_accounts
  ADD COLUMN IF NOT EXISTS account_name_ar text,
  ADD COLUMN IF NOT EXISTS is_posting boolean NOT NULL DEFAULT true;
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id),
  ADD COLUMN IF NOT EXISTS reversal_of uuid REFERENCES public.journal_entries(id);
CREATE UNIQUE INDEX IF NOT EXISTS journal_one_reversal ON public.journal_entries(reversal_of) WHERE reversal_of IS NOT NULL;
CREATE INDEX IF NOT EXISTS journal_financial_scope ON public.journal_entries(company_id, branch_id, entry_date, id) WHERE status='posted';

CREATE OR REPLACE FUNCTION public.erpx_validate_account_structure()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'Account company is immutable.' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.account_code,NEW.account_type) IS DISTINCT FROM (OLD.account_code,OLD.account_type)
    AND EXISTS (SELECT FROM public.journal_entry_lines WHERE account_id=OLD.id) THEN
    RAISE EXCEPTION 'Used account codes and types cannot be changed.' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' AND NEW.parent_account_id IS NULL AND NEW.is_posting THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND (NEW.parent_account_id, NEW.is_posting) IS NOT DISTINCT FROM (OLD.parent_account_id, OLD.is_posting) THEN
    RETURN NEW;
  END IF;
  -- Serialize structural moves per company, including simultaneous opposing moves.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.company_id::text, 47201));
  IF NOT NEW.is_posting AND EXISTS (SELECT FROM public.journal_entry_lines WHERE account_id=NEW.id) THEN
    RAISE EXCEPTION 'An account with journal lines must remain a posting account.' USING ERRCODE='23514';
  END IF;
  IF NEW.is_posting AND EXISTS (SELECT FROM public.chart_of_accounts WHERE parent_account_id=NEW.id AND company_id=NEW.company_id) THEN
    RAISE EXCEPTION 'A parent account cannot accept postings.' USING ERRCODE='23514';
  END IF;
  IF NEW.parent_account_id IS NOT NULL THEN
    PERFORM 1 FROM public.chart_of_accounts
      WHERE id=NEW.parent_account_id AND company_id=NEW.company_id AND NOT is_posting FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose a non-posting parent in this company.' USING ERRCODE='23514'; END IF;
    IF EXISTS (
      WITH RECURSIVE ancestors AS (
        SELECT id,parent_account_id FROM public.chart_of_accounts WHERE id=NEW.parent_account_id
        UNION
        SELECT a.id,a.parent_account_id FROM public.chart_of_accounts a JOIN ancestors b ON a.id=b.parent_account_id
          WHERE a.company_id=NEW.company_id
      )
      SELECT 1 FROM ancestors WHERE id=NEW.id
    ) THEN RAISE EXCEPTION 'Circular account hierarchy.' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS erpx_validate_account_structure ON public.chart_of_accounts;
CREATE TRIGGER erpx_validate_account_structure BEFORE INSERT OR UPDATE ON public.chart_of_accounts
FOR EACH ROW EXECUTE FUNCTION public.erpx_validate_account_structure();

CREATE OR REPLACE FUNCTION public.save_financial_account(p_company_id uuid,p_id uuid,p_code text,p_name text,
  p_type text,p_active boolean,p_name_ar text,p_parent uuid,p_posting boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE account_id uuid; account_row public.chart_of_accounts%ROWTYPE;
BEGIN
  IF length(btrim(coalesce(p_name_ar,'')))>255 OR p_posting IS NULL OR p_active IS NULL THEN
    RAISE EXCEPTION 'Invalid account details.' USING ERRCODE='22023';
  END IF;
  IF NOT public.business_can_access(p_company_id,'finance_accounts',true) THEN
    RAISE EXCEPTION 'Finance permission required.' USING ERRCODE='42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,47201));
  account_id := (public.save_business_account(p_company_id,p_id,p_code,p_name,p_type,p_active)->>'id')::uuid;
  UPDATE public.chart_of_accounts SET account_name_ar=nullif(btrim(p_name_ar),''),parent_account_id=p_parent,
    is_posting=p_posting WHERE id=account_id AND company_id=p_company_id RETURNING * INTO account_row;
  RETURN to_jsonb(account_row);
END $$;

CREATE OR REPLACE FUNCTION public.erpx_guard_journal_header()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_branch uuid;
BEGIN
  IF TG_OP<>'INSERT' AND OLD.status='posted' THEN
    RAISE EXCEPTION 'Posted journal is immutable.' USING ERRCODE='55000';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF NEW.status IS DISTINCT FROM 'posted' THEN RETURN NEW; END IF;
  IF NEW.entry_date>current_date THEN RAISE EXCEPTION 'Future posting date.' USING ERRCODE='22023'; END IF;
  SELECT u.branch_id INTO actor_branch FROM public.users u WHERE u.id=NEW.created_by AND u.company_id=NEW.company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal actor must belong to company.' USING ERRCODE='42501'; END IF;
  IF NEW.entry_number LIKE 'POS-%' THEN
    SELECT branch_id INTO NEW.branch_id FROM public.sales WHERE company_id=NEW.company_id AND sale_number=NEW.entry_number;
  ELSIF NEW.entry_number LIKE 'INV-%' THEN
    SELECT coalesce(branch_id,actor_branch) INTO NEW.branch_id FROM public.invoices WHERE company_id=NEW.company_id AND id::text=substr(NEW.entry_number,5);
  ELSIF NEW.entry_number LIKE 'RCPT-%' THEN
    SELECT coalesce(p.branch_id,j.branch_id,actor_branch) INTO NEW.branch_id FROM public.payments p
      LEFT JOIN public.journal_entries j ON j.company_id=p.company_id AND j.entry_number='INV-'||p.invoice_id
      WHERE p.company_id=NEW.company_id AND p.payment_number=NEW.entry_number;
  ELSIF NEW.entry_number LIKE 'REC-%' THEN
    SELECT w.branch_id INTO NEW.branch_id FROM public.inventory_movements m JOIN public.warehouses w ON w.id=m.warehouse_id
      WHERE m.company_id=NEW.company_id AND m.movement_number=NEW.entry_number;
  ELSE
    NEW.branch_id := coalesce(NEW.branch_id,actor_branch);
  END IF;
  IF (actor_branch IS NOT NULL AND actor_branch IS DISTINCT FROM NEW.branch_id) OR
    (NEW.branch_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.branches b WHERE b.id=NEW.branch_id AND b.company_id=NEW.company_id AND b.status='active')) THEN
    RAISE EXCEPTION 'Journal branch denied.' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS erpx_guard_journal_header ON public.journal_entries;
CREATE TRIGGER erpx_guard_journal_header BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION public.erpx_guard_journal_header();

CREATE OR REPLACE FUNCTION public.erpx_guard_journal_line()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE header_status text; header_company uuid; header_xid xid;
BEGIN
  IF TG_OP<>'INSERT' AND EXISTS (SELECT FROM public.journal_entries WHERE id=OLD.journal_entry_id AND status='posted') THEN
    RAISE EXCEPTION 'Posted journal lines are immutable.' USING ERRCODE='55000';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  SELECT status,company_id,xmin INTO header_status,header_company,header_xid
    FROM public.journal_entries WHERE id=NEW.journal_entry_id FOR SHARE;
  IF header_status='posted' THEN
    -- Existing business commands insert the header and its lines in one transaction.
    IF TG_OP<>'INSERT' OR header_xid<>pg_current_xact_id()::xid THEN
      RAISE EXCEPTION 'Posted journal lines are immutable.' USING ERRCODE='55000';
    END IF;
    PERFORM 1 FROM public.chart_of_accounts WHERE id=NEW.account_id AND company_id=header_company
      AND is_posting AND (is_active OR EXISTS (SELECT FROM public.journal_entries WHERE id=NEW.journal_entry_id AND reversal_of IS NOT NULL)) FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'A valid posting account in this company is required.' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS erpx_guard_journal_line ON public.journal_entry_lines;
CREATE TRIGGER erpx_guard_journal_line BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entry_lines
FOR EACH ROW EXECUTE FUNCTION public.erpx_guard_journal_line();

CREATE OR REPLACE FUNCTION public.erpx_verify_posted_journal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE debit numeric; credit numeric; valid boolean; source_invoice uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM 'posted' THEN RETURN NULL; END IF;
  SELECT sum(l.debit_amount),sum(l.credit_amount),
    count(*)>=2 AND bool_and(l.debit_amount IS NOT NULL AND l.credit_amount IS NOT NULL
      AND l.debit_amount>=0 AND l.credit_amount>=0 AND (l.debit_amount=0 OR l.credit_amount=0)
      AND l.debit_amount::text NOT IN ('NaN','Infinity','-Infinity')
      AND l.credit_amount::text NOT IN ('NaN','Infinity','-Infinity')
      AND a.company_id=NEW.company_id AND a.is_posting AND (a.is_active OR NEW.reversal_of IS NOT NULL))
    INTO debit,credit,valid FROM public.journal_entry_lines l JOIN public.chart_of_accounts a ON a.id=l.account_id
    WHERE l.journal_entry_id=NEW.id;
  IF valid IS DISTINCT FROM true OR debit IS NULL OR debit<=0 OR debit<>credit THEN
    RAISE EXCEPTION 'Journal must have positive, balanced totals and valid accounts.' USING ERRCODE='23514';
  END IF;
  IF NEW.entry_number LIKE 'POS-%' THEN
    SELECT invoice_id INTO source_invoice FROM public.sales WHERE company_id=NEW.company_id AND sale_number=NEW.entry_number;
  ELSIF NEW.entry_number LIKE 'INV-%' THEN
    SELECT id INTO source_invoice FROM public.invoices WHERE company_id=NEW.company_id AND id::text=substr(NEW.entry_number,5);
  ELSIF NEW.entry_number LIKE 'RCPT-%' THEN
    SELECT invoice_id INTO source_invoice FROM public.payments WHERE company_id=NEW.company_id AND payment_number=NEW.entry_number;
  END IF;
  INSERT INTO public.audit_logs(company_id,user_id,action,entity_type,entity_id,old_values,new_values)
  VALUES(NEW.company_id,NEW.created_by,CASE WHEN NEW.reversal_of IS NULL THEN 'financial_posted' ELSE 'financial_reversed' END,
    'journal_entry',NEW.id,CASE WHEN NEW.reversal_of IS NOT NULL THEN jsonb_build_object('journal_id',NEW.reversal_of) END,
    jsonb_build_object('reference',NEW.entry_number,'branch_id',NEW.branch_id,'posting_date',NEW.entry_date,
      'invoice_id',source_invoice,'debit',debit,'credit',credit));
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS erpx_verify_posted_journal ON public.journal_entries;
CREATE CONSTRAINT TRIGGER erpx_verify_posted_journal AFTER INSERT OR UPDATE ON public.journal_entries
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.erpx_verify_posted_journal();

DROP POLICY IF EXISTS erpx_manual_journal_insert ON public.journal_entries;
CREATE POLICY erpx_manual_journal_insert ON public.journal_entries AS RESTRICTIVE FOR INSERT TO anon,authenticated
  WITH CHECK (status='draft' AND reversal_of IS NULL);
DROP POLICY IF EXISTS erpx_manual_journal_update ON public.journal_entries;
CREATE POLICY erpx_manual_journal_update ON public.journal_entries AS RESTRICTIVE FOR UPDATE TO anon,authenticated
  USING (status='draft') WITH CHECK (status='draft' AND reversal_of IS NULL);
DROP POLICY IF EXISTS erpx_manual_journal_delete ON public.journal_entries;
CREATE POLICY erpx_manual_journal_delete ON public.journal_entries AS RESTRICTIVE FOR DELETE TO anon,authenticated USING (status='draft');
REVOKE TRUNCATE ON public.journal_entries,public.journal_entry_lines,public.audit_logs FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION erpx_private.financial_journal_in_scope(p_company uuid,p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT public.business_can_access(p_company,'finance_journal',false)
    AND EXISTS (SELECT FROM public.users u WHERE u.id=auth.uid() AND u.company_id=p_company
      AND (u.branch_id IS NULL OR (u.branch_id=p_branch AND EXISTS (
        SELECT FROM public.branches b WHERE b.id=p_branch AND b.company_id=p_company AND b.status='active'))));
$$;
DROP POLICY IF EXISTS erpx_posted_journal_scope ON public.journal_entries;
CREATE POLICY erpx_posted_journal_scope ON public.journal_entries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (status IS DISTINCT FROM 'posted' OR erpx_private.financial_journal_in_scope(company_id,branch_id));
DROP POLICY IF EXISTS erpx_financial_audit_select ON public.audit_logs;
CREATE POLICY erpx_financial_audit_select ON public.audit_logs AS RESTRICTIVE FOR SELECT TO authenticated
  USING (entity_type<>'journal_entry' OR EXISTS (
    SELECT FROM public.journal_entries j WHERE j.id=entity_id AND erpx_private.financial_journal_in_scope(j.company_id,j.branch_id)));
DROP POLICY IF EXISTS erpx_financial_audit_insert ON public.audit_logs;
CREATE POLICY erpx_financial_audit_insert ON public.audit_logs AS RESTRICTIVE FOR INSERT TO anon,authenticated
  WITH CHECK (entity_type<>'journal_entry');
DROP POLICY IF EXISTS erpx_financial_audit_update ON public.audit_logs;
CREATE POLICY erpx_financial_audit_update ON public.audit_logs AS RESTRICTIVE FOR UPDATE TO anon,authenticated
  USING (entity_type<>'journal_entry') WITH CHECK (entity_type<>'journal_entry');
DROP POLICY IF EXISTS erpx_financial_audit_delete ON public.audit_logs;
CREATE POLICY erpx_financial_audit_delete ON public.audit_logs AS RESTRICTIVE FOR DELETE TO anon,authenticated USING (entity_type<>'journal_entry');

CREATE OR REPLACE FUNCTION public.reverse_manual_journal(p_entry uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE original public.journal_entries%ROWTYPE; result uuid; memo text;
BEGIN
  memo:=btrim(coalesce(p_reason,''));
  IF length(memo) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'A reversal reason is required.' USING ERRCODE='22023'; END IF;
  SELECT * INTO original FROM public.journal_entries WHERE id=p_entry AND status='posted'
    AND entry_number LIKE 'BR-%' AND reversal_of IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT erpx_private.financial_journal_in_scope(original.company_id,original.branch_id)
    OR NOT public.business_can_access(original.company_id,'finance_journal',true) THEN
    RAISE EXCEPTION 'Manual journal unavailable.' USING ERRCODE='42501';
  END IF;
  SELECT id INTO result FROM public.journal_entries WHERE reversal_of=p_entry;
  IF FOUND THEN
    IF NOT EXISTS (SELECT FROM public.journal_entries WHERE id=result AND description=memo) THEN
      RAISE EXCEPTION 'Journal already reversed with a different reason.' USING ERRCODE='22023';
    END IF;
    RETURN result;
  END IF;
  INSERT INTO public.journal_entries(company_id,entry_number,entry_date,description,status,created_by,branch_id,reversal_of)
    VALUES(original.company_id,'REV-'||p_entry,current_date,memo,'posted',auth.uid(),original.branch_id,p_entry) RETURNING id INTO result;
  INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit_amount,credit_amount,line_number)
    SELECT result,account_id,credit_amount,debit_amount,line_number FROM public.journal_entry_lines WHERE journal_entry_id=p_entry;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.read_financial_journal_audit(p_entry uuid)
RETURNS TABLE(id uuid,action varchar,user_id uuid,created_at timestamptz,new_values jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.journal_entries j WHERE j.id=p_entry AND j.status='posted'
    AND erpx_private.financial_journal_in_scope(j.company_id,j.branch_id)) THEN
    RAISE EXCEPTION 'Journal unavailable.' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT a.id,a.action,a.user_id,a.created_at,a.new_values
    FROM public.audit_logs a JOIN public.journal_entries j ON j.id=a.entity_id AND j.company_id=a.company_id
    WHERE a.entity_type='journal_entry' AND (j.id=p_entry OR j.reversal_of=p_entry)
    ORDER BY a.created_at,a.id;
END $$;

REVOKE ALL ON FUNCTION public.erpx_validate_account_structure(),public.erpx_guard_journal_header(),
  public.erpx_guard_journal_line(),public.erpx_verify_posted_journal() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.save_financial_account(uuid,uuid,text,text,text,boolean,text,uuid,boolean),
  erpx_private.financial_journal_in_scope(uuid,uuid),public.reverse_manual_journal(uuid,text),public.read_financial_journal_audit(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_financial_account(uuid,uuid,text,text,text,boolean,text,uuid,boolean),
  erpx_private.financial_journal_in_scope(uuid,uuid),public.reverse_manual_journal(uuid,text),public.read_financial_journal_audit(uuid) TO authenticated;
COMMIT;
