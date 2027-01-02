-- Prepared only
alter table public.stores add column if not exists active_product_image_limit integer not null default 50;
-- Add an ownership checked trigger after confirming image column names.
