BEGIN;

-- A fresh install already defines the read and write policies for these tables.
-- Preserve hosted installations where one of the legacy tables is absent.
ALTER TABLE IF EXISTS public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.product_categories ENABLE ROW LEVEL SECURITY;

COMMIT;
