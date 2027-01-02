-- One read-only result set for the confirmed OROOD text-ID schema.
select jsonb_build_object(
  'relations', jsonb_build_object(
    'stores', to_regclass('public.stores'), 'offers', to_regclass('public.offers'), 'storage_objects', to_regclass('storage.objects')
  ),
  'columns', coalesce((select jsonb_agg(to_jsonb(c) order by c.table_name,c.ordinal_position)
    from information_schema.columns c where c.table_schema='public' and c.table_name in ('stores','offers')), '[]'::jsonb),
  'functions', coalesce((select jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure,'result',pg_get_function_result(p.oid),'security_definer',p.prosecdef,'owner',pg_get_userbyid(p.proowner)) order by 1)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('update_merchant_store','orood_edit_store_v1','cleanup_expired_offers','is_admin')), '[]'::jsonb),
  'triggers', coalesce((select jsonb_agg(to_jsonb(t) order by t.event_object_table,t.trigger_name,t.event_manipulation)
    from information_schema.triggers t where t.event_object_schema='public' and t.event_object_table in ('stores','offers')), '[]'::jsonb),
  'policies', coalesce((select jsonb_agg(jsonb_build_object('table_name',c.relname,'policy_name',pol.polname,'using',pg_get_expr(pol.polqual,pol.polrelid),'check',pg_get_expr(pol.polwithcheck,pol.polrelid)) order by c.relname,pol.polname)
    from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('stores','offers')), '[]'::jsonb),
  'storage_policies', coalesce((select jsonb_agg(jsonb_build_object('table_name',c.relname,'policy_name',pol.polname,'using',pg_get_expr(pol.polqual,pol.polrelid),'check',pg_get_expr(pol.polwithcheck,pol.polrelid)) order by pol.polname)
    from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relname='objects'), '[]'::jsonb),
  'storage_columns', coalesce((select jsonb_agg(to_jsonb(c) order by c.ordinal_position)
    from information_schema.columns c where c.table_schema='storage' and c.table_name='objects' and c.column_name in ('name','bucket_id','owner','metadata')), '[]'::jsonb)
) as orood_schema_metadata;
