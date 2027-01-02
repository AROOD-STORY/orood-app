-- Read-only diagnostic. Run in the existing OROOD Supabase SQL Editor and return the complete result sets.
select current_database() as database_name, current_user as database_user,
       to_regclass('public.stores') as stores_table,
       to_regclass('public.offers') as offers_table,
       to_regclass('storage.objects') as storage_objects;

select table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default
from information_schema.columns
where table_schema='public' and table_name in ('stores','offers')
order by table_name,ordinal_position;

select p.oid::regprocedure as signature,pg_get_function_result(p.oid) as result_type,
       p.prosecdef,pg_get_userbyid(p.proowner) as owner
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
('update_merchant_store','orood_edit_store_v1','cleanup_expired_offers','is_admin')
order by 1;

select event_object_table,trigger_name,event_manipulation,action_statement
from information_schema.triggers
where event_object_schema='public' and event_object_table in ('stores','offers')
order by event_object_table,trigger_name,event_manipulation;

select c.relname as table_name,pol.polname as policy_name,
       pg_get_expr(pol.polqual,pol.polrelid) as using_expression,
       pg_get_expr(pol.polwithcheck,pol.polrelid) as check_expression
from pg_policy pol join pg_class c on c.oid=pol.polrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('stores','offers')
order by c.relname,pol.polname;

select column_name,data_type,udt_name
from information_schema.columns
where table_schema='storage' and table_name='objects'
  and column_name in ('name','bucket_id','owner','metadata')
order by ordinal_position;
