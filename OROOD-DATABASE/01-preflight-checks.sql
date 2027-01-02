-- Read-only preflight
select current_database(), current_user, to_regclass('public.stores'), to_regclass('public.offers'), to_regclass('storage.objects');
select table_name,column_name,data_type from information_schema.columns where table_schema='public' and table_name in ('stores','offers');
