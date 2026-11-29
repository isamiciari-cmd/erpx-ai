BEGIN;

ALTER TABLE public.invoices ADD COLUMN zatca_payment_means_code text;

CREATE TABLE public.zatca_preparation_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL UNIQUE REFERENCES public.companies(id),
  seller_details jsonb NOT NULL CHECK (jsonb_typeof(seller_details) = 'object'),
  last_icv bigint NOT NULL DEFAULT 0 CHECK (last_icv >= 0),
  last_hash text NOT NULL
);

CREATE TABLE public.zatca_preparation_buyers (
  company_id uuid NOT NULL REFERENCES public.companies(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  PRIMARY KEY (company_id, customer_id)
);

CREATE TABLE public.zatca_prepared_standard_documents (
  invoice_id uuid PRIMARY KEY REFERENCES public.invoices(id),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  unit_id uuid NOT NULL REFERENCES public.zatca_preparation_units(id),
  icv bigint NOT NULL CHECK (icv > 0),
  draft_number text NOT NULL,
  final_number text NOT NULL,
  uuid uuid NOT NULL UNIQUE,
  pih text NOT NULL,
  invoice_hash text NOT NULL CHECK (invoice_hash ~ '^[A-Za-z0-9+/]{43}=$'),
  snapshot jsonb NOT NULL,
  xml text NOT NULL,
  UNIQUE(unit_id, icv),
  UNIQUE(company_id, final_number)
);

ALTER TABLE public.zatca_preparation_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zatca_preparation_buyers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zatca_prepared_standard_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zatca_preparation_units, public.zatca_preparation_buyers,
  public.zatca_prepared_standard_documents FROM PUBLIC, anon, authenticated;

COMMIT;
