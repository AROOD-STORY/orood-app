-- Prepared only
alter table public.stores add column if not exists owner_name text;
alter table public.stores add column if not exists whatsapp_number text;
alter table public.stores add column if not exists working_days text;
alter table public.stores add column if not exists holidays text;
alter table public.stores add column if not exists logo_url text;
alter table public.stores add column if not exists latitude double precision;
alter table public.stores add column if not exists longitude double precision;
