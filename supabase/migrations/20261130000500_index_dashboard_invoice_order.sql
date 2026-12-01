-- Company-scoped dashboard invoice pages ordered by date, then by ID.
CREATE INDEX IF NOT EXISTS idx_invoices_company_issue_date_id
  ON public.invoices (company_id, issue_date DESC, id ASC);
