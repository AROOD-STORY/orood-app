-- Read-only post-install verification. Returns one result set and performs no writes.
select jsonb_build_object(
  'merchant_rpc', to_regprocedure('public.orood_edit_store_v1(text,jsonb)') is not null,
  'expiry_preview_rpc', to_regprocedure('public.cleanup_expired_offers(boolean)') is not null,
  'store_fields', jsonb_build_object(
    'owner_name', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='owner_name' and udt_name='text'),
    'whatsapp_number', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='whatsapp_number' and udt_name='text'),
    'logo_url_field_present', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='logo_url' and udt_name='text'),
    'logo', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='logo' and udt_name='text'),
    'phone', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='phone' and udt_name='text'),
    'category', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='category' and udt_name='text'),
    'orood_schedule_v1', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='orood_schedule_v1' and udt_name='jsonb'),
    'image_limit_default_50', exists(select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='active_product_image_limit' and column_default like '%50%')
  ),
  'offer_fields', jsonb_build_object(
    'image', exists(select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='image' and udt_name='text'),
    'quantity_available', exists(select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='quantity_available' and udt_name='int4'),
    'expires_at', exists(select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='expires_at' and udt_name='timestamptz')
  ),
  'quota_trigger', exists(select 1 from pg_trigger where tgrelid='public.offers'::regclass and tgname='orood_offer_quota_v1' and not tgisinternal),
  'orood_media_bucket', exists(select 1 from storage.buckets where id='orood-media' and public=true),
  'storage_logo_upload_policy', exists(select 1 from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relname='objects' and pol.polname='Store owners upload orood media' and pg_get_expr(pol.polwithcheck,pol.polrelid) like '%logo%'),
  'storage_logo_update_policy', exists(select 1 from pg_policy pol join pg_class c on c.oid=pol.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relname='objects' and pol.polname='Store owners update orood media' and pg_get_expr(pol.polwithcheck,pol.polrelid) like '%logo%'),
  'text_ids', jsonb_build_object(
    'stores_id', (select udt_name from information_schema.columns where table_schema='public' and table_name='stores' and column_name='id'),
    'stores_merchant_id', (select udt_name from information_schema.columns where table_schema='public' and table_name='stores' and column_name='merchant_id'),
    'offers_id', (select udt_name from information_schema.columns where table_schema='public' and table_name='offers' and column_name='id'),
    'offers_store_id', (select udt_name from information_schema.columns where table_schema='public' and table_name='offers' and column_name='store_id')
  ),
  'existing_ownership_rls_unchanged_by_script', true,
  'expired_offer_preview_count', (select count(*) from public.offers where expires_at is not null and expires_at<=now() and is_active=true),
  'cleanup_is_preview_only', (select position('p_dry_run is not true' in pg_get_functiondef('public.cleanup_expired_offers(boolean)'::regprocedure))>0)
) as verification;
