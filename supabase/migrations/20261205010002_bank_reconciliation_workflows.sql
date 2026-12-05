BEGIN;
CREATE FUNCTION public.import_bank_statement(p_company uuid,p_bank_account uuid,p_start date,p_end date,p_opening numeric,p_closing numeric,p_rows jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; result public.bank_statements%ROWTYPE; item jsonb; amount numeric; movement numeric:=0; booked date; replay uuid;
BEGIN
 SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=p_bank_account AND company_id=p_company AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank account unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
 PERFORM erpx_private.financial_money(p_opening);PERFORM erpx_private.financial_money(p_closing);
 IF p_start IS NULL OR p_end IS NULL OR p_start>p_end OR p_end>current_date OR p_end-p_start>366
   OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 1000 THEN
   RAISE EXCEPTION 'Valid statement period and rows required.' USING ERRCODE='22023'; END IF;
 replay:=erpx_private.begin_financial_command(p_company,p_request,'bank_import',jsonb_build_object('bank',p_bank_account,'start',p_start,'end',p_end,'opening',p_opening,'closing',p_closing,'rows',p_rows));
 IF replay IS NOT NULL THEN RETURN(SELECT to_jsonb(s) FROM public.bank_statements s WHERE id=replay); END IF;
 IF EXISTS(SELECT FROM public.bank_statements WHERE bank_account_id=p_bank_account AND starts_on<=p_end AND ends_on>=p_start) THEN
   RAISE EXCEPTION 'Bank statement periods must not overlap.' USING ERRCODE='23514'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   amount:=erpx_private.financial_money((item->>'amount')::numeric);booked:=(item->>'booked_on')::date;
   IF amount=0 OR booked IS NULL OR booked NOT BETWEEN p_start AND p_end OR length(btrim(coalesce(item->>'external_id',''))) NOT BETWEEN 1 AND 120
      OR length(coalesce(item->>'description',''))>1000 THEN RAISE EXCEPTION 'Invalid bank statement row.' USING ERRCODE='22023'; END IF;
   movement:=movement+amount;
 END LOOP;
 IF p_opening+movement<>p_closing THEN RAISE EXCEPTION 'Bank statement arithmetic does not reconcile.' USING ERRCODE='23514'; END IF;
 INSERT INTO public.bank_statements(company_id,branch_id,bank_account_id,starts_on,ends_on,opening_balance,closing_balance,created_by,request_id)
   VALUES(p_company,bank.branch_id,p_bank_account,p_start,p_end,p_opening,p_closing,auth.uid(),p_request) RETURNING * INTO result;
 INSERT INTO public.bank_statement_lines(company_id,bank_account_id,statement_id,external_id,booked_on,description,amount)
   SELECT p_company,p_bank_account,result.id,btrim(value->>'external_id'),(value->>'booked_on')::date,coalesce(value->>'description',''),(value->>'amount')::numeric FROM jsonb_array_elements(p_rows);
 PERFORM erpx_private.finish_financial_command(p_company,p_request,result.id);
 PERFORM erpx_private.financial_audit(p_company,'bank_statement_imported','bank_statement',result.id,jsonb_build_object('rows',jsonb_array_length(p_rows),'request_id',p_request));
 RETURN to_jsonb(result);
END $$;

CREATE FUNCTION erpx_private.apply_bank_match(p_company uuid,p_line uuid,p_allocations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; statement public.bank_statements%ROWTYPE; line public.bank_statement_lines%ROWTYPE;
 item jsonb; amount numeric; existing numeric; matched numeric; native_amount numeric; date date; allocated numeric:=0;
BEGIN
 SELECT * INTO line FROM public.bank_statement_lines WHERE id=p_line AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank line unavailable.' USING ERRCODE='42501'; END IF;
 SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=line.bank_account_id AND company_id=p_company AND is_active FOR UPDATE;
 PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
 SELECT * INTO statement FROM public.bank_statements WHERE id=line.statement_id FOR UPDATE;
 IF statement.status<>'imported' OR jsonb_typeof(p_allocations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_allocations) NOT BETWEEN 1 AND 200 THEN
   RAISE EXCEPTION 'An unapproved statement and valid match allocations are required.' USING ERRCODE='55000'; END IF;
 SELECT coalesce(sum(m.amount),0) INTO matched FROM public.bank_statement_matches m WHERE m.statement_line_id=p_line;
 IF(SELECT count(DISTINCT value->>'journal_line_id') FROM jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) THEN
   RAISE EXCEPTION 'Duplicate bank journal allocation.' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_allocations) ORDER BY value->>'journal_line_id' LOOP
   amount:=erpx_private.financial_money((item->>'amount')::numeric);
   SELECT l.debit_amount-l.credit_amount,j.entry_date INTO native_amount,date FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
     WHERE l.id=(item->>'journal_line_id')::uuid AND l.account_id=bank.account_id AND j.company_id=p_company AND j.status='posted'
       AND j.branch_id IS NOT DISTINCT FROM bank.branch_id FOR SHARE OF l,j;
   IF NOT FOUND OR date>line.booked_on OR amount=0 OR sign(amount)<>sign(native_amount) OR sign(amount)<>sign(line.amount) THEN
     RAISE EXCEPTION 'Bank match must reference a same-branch posted bank movement with matching direction and date.' USING ERRCODE='42501'; END IF;
   SELECT coalesce(sum(m.amount),0) INTO existing FROM public.bank_statement_matches m WHERE m.journal_line_id=(item->>'journal_line_id')::uuid;
   IF abs(existing+amount)>abs(native_amount) THEN RAISE EXCEPTION 'Bank journal movement is overallocated.' USING ERRCODE='22023'; END IF;
   allocated:=allocated+amount;
 END LOOP;
 IF abs(matched+allocated)>abs(line.amount) THEN RAISE EXCEPTION 'Bank statement line is overallocated.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.bank_statement_matches(statement_line_id,journal_line_id,amount,created_by)
   SELECT p_line,(value->>'journal_line_id')::uuid,(value->>'amount')::numeric,auth.uid() FROM jsonb_array_elements(p_allocations)
   ON CONFLICT(statement_line_id,journal_line_id) DO UPDATE SET amount=bank_statement_matches.amount+excluded.amount,created_by=auth.uid();
 PERFORM erpx_private.financial_audit(p_company,'bank_statement_matched','bank_statement_line',p_line,jsonb_build_object('amount',allocated));
 RETURN jsonb_build_object('id',p_line,'amount',line.amount,'matched_amount',matched+allocated,'complete',matched+allocated=line.amount);
END $$;
CREATE FUNCTION public.match_bank_statement_line(p_company uuid,p_line uuid,p_allocations jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE replay uuid; result jsonb; bank public.financial_bank_accounts%ROWTYPE;
BEGIN
 SELECT b.* INTO bank FROM public.financial_bank_accounts b JOIN public.bank_statement_lines l ON l.bank_account_id=b.id WHERE l.id=p_line AND b.company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank line unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
 replay:=erpx_private.begin_financial_command(p_company,p_request,'bank_match',jsonb_build_object('line',p_line,'allocations',p_allocations));
 IF replay IS NOT NULL THEN RETURN jsonb_build_object('id',replay,'replayed',true); END IF;
 result:=erpx_private.apply_bank_match(p_company,p_line,p_allocations);
 PERFORM erpx_private.finish_financial_command(p_company,p_request,p_line);
 RETURN result;
END $$;
CREATE FUNCTION public.unmatch_bank_statement_line(p_company uuid,p_line uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; statement public.bank_statements%ROWTYPE;
BEGIN
 SELECT b.* INTO bank FROM public.financial_bank_accounts b JOIN public.bank_statement_lines l ON l.bank_account_id=b.id WHERE l.id=p_line AND b.company_id=p_company FOR UPDATE OF b;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank line unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
 SELECT s.* INTO statement FROM public.bank_statements s JOIN public.bank_statement_lines l ON l.statement_id=s.id WHERE l.id=p_line FOR UPDATE OF s;
 IF statement.status<>'imported' OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Only unapproved reconciliation can be unmatched with a reason.' USING ERRCODE='55000'; END IF;
 DELETE FROM public.bank_statement_matches WHERE statement_line_id=p_line;
 PERFORM erpx_private.financial_audit(p_company,'bank_statement_unmatched','bank_statement_line',p_line,jsonb_build_object('reason',p_reason));
 RETURN jsonb_build_object('id',p_line,'matched_amount',0);
END $$;
CREATE FUNCTION public.post_bank_fee(p_company uuid,p_line uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bank public.financial_bank_accounts%ROWTYPE; line public.bank_statement_lines%ROWTYPE; journal uuid; replay uuid; native_line uuid; fee uuid;
BEGIN
 SELECT * INTO line FROM public.bank_statement_lines WHERE id=p_line AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank line unavailable.' USING ERRCODE='42501'; END IF;
 SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=line.bank_account_id AND company_id=p_company AND is_active FOR UPDATE;
 PERFORM erpx_private.require_financial_access(p_company,bank.branch_id,true);
 replay:=erpx_private.begin_financial_command(p_company,p_request,'bank_fee',jsonb_build_object('line',p_line));
 IF replay IS NOT NULL THEN RETURN jsonb_build_object('id',p_line,'journal_id',replay,'replayed',true); END IF;
 IF line.amount>=0 OR EXISTS(SELECT FROM public.bank_statement_matches WHERE statement_line_id=p_line)
   OR NOT EXISTS(SELECT FROM public.bank_statements WHERE id=line.statement_id AND status='imported') THEN
   RAISE EXCEPTION 'Fee posting requires an unmatched negative statement line.' USING ERRCODE='22023'; END IF;
 fee:=erpx_private.financial_account(p_company,'bank_fees');
 journal:=erpx_private.write_financial_journal(p_company,bank.branch_id,line.booked_on,'BANKFEE-'||p_request,'Bank fee: '||line.description,
   jsonb_build_array(jsonb_build_object('account_id',fee,'debit',-line.amount,'credit',0),jsonb_build_object('account_id',bank.account_id,'debit',0,'credit',-line.amount)));
 SELECT id INTO native_line FROM public.journal_entry_lines WHERE journal_entry_id=journal AND account_id=bank.account_id;
 PERFORM erpx_private.apply_bank_match(p_company,p_line,jsonb_build_array(jsonb_build_object('journal_line_id',native_line,'amount',line.amount)));
 PERFORM erpx_private.finish_financial_command(p_company,p_request,journal);
 PERFORM erpx_private.financial_audit(p_company,'bank_fee_posted','bank_statement_line',p_line,jsonb_build_object('journal_id',journal,'request_id',p_request,'vat_amount',0));
 RETURN jsonb_build_object('id',p_line,'journal_id',journal,'amount',-line.amount,'vat_amount',0);
END $$;
CREATE FUNCTION public.approve_bank_reconciliation(p_company uuid,p_statement uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE statement public.bank_statements%ROWTYPE; bank public.financial_bank_accounts%ROWTYPE; ledger numeric; previous numeric;
BEGIN
 SELECT * INTO statement FROM public.bank_statements WHERE id=p_statement AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank statement unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM erpx_private.require_financial_reviewer(p_company,statement.branch_id,statement.created_by);
 IF statement.status='approved' THEN RETURN to_jsonb(statement); END IF;
 IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Reconciliation review reason required.' USING ERRCODE='22023'; END IF;
 SELECT * INTO bank FROM public.financial_bank_accounts WHERE id=statement.bank_account_id FOR UPDATE;
 SELECT * INTO statement FROM public.bank_statements WHERE id=p_statement AND company_id=p_company FOR UPDATE;
 IF statement.status='approved' THEN RETURN to_jsonb(statement); END IF;
 IF EXISTS(SELECT FROM public.bank_statement_lines l LEFT JOIN LATERAL(SELECT sum(m.amount) total FROM public.bank_statement_matches m WHERE m.statement_line_id=l.id) matched ON true
   WHERE l.statement_id=p_statement AND coalesce(matched.total,0)<>l.amount) THEN RAISE EXCEPTION 'All statement lines must reconcile before approval.' USING ERRCODE='23514'; END IF;
 SELECT coalesce(sum(l.debit_amount-l.credit_amount),0),coalesce(sum(l.debit_amount-l.credit_amount) FILTER(WHERE j.entry_date<statement.starts_on),0)
   INTO ledger,previous FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
   WHERE j.company_id=p_company AND j.status='posted' AND j.entry_date<=statement.ends_on AND l.account_id=bank.account_id AND j.branch_id IS NOT DISTINCT FROM bank.branch_id;
 IF ledger<>statement.closing_balance OR previous<>statement.opening_balance THEN RAISE EXCEPTION 'Bank opening or closing balance differs from the native ledger.' USING ERRCODE='23514'; END IF;
 UPDATE public.bank_statements SET status='approved',approved_by=auth.uid() WHERE id=p_statement RETURNING * INTO statement;
 PERFORM erpx_private.financial_audit(p_company,'bank_reconciliation_approved','bank_statement',p_statement,jsonb_build_object('reason',p_reason,'difference',ledger-statement.closing_balance));
 RETURN to_jsonb(statement);
END $$;
REVOKE ALL ON FUNCTION erpx_private.apply_bank_match(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
 AND p.proname IN('import_bank_statement','match_bank_statement_line','unmatch_bank_statement_line','post_bank_fee','approve_bank_reconciliation') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;
COMMIT;
