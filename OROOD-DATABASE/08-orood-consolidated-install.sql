-- OROOD consolidated incremental installation for the confirmed TEXT identifier schema.
-- REVIEW ONLY. Do not run until the read-only diagnostic result confirms every referenced column.
-- No rows are deleted, no IDs are converted, and existing RLS policies are preserved.

begin;

do $$
begin
  if to_regclass('public.stores') is null or to_regclass('public.offers') is null then
    raise exception 'OROOD preflight failed: public.stores and public.offers are required';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='id' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='merchant_id' and udt_name='uuid')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='id' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='store_id' and udt_name='text') then
    raise exception 'OROOD preflight failed: expected text store/offer keys and UUID merchant_id';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='name' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='owner_name' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='phone' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='category' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='category_name' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='address_text' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='open_time' and udt_name='time')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='close_time' and udt_name='time')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='is_open' and udt_name='bool')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='approval_status' and udt_name='text') then
    raise exception 'OROOD preflight failed: required merchant columns are missing';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='image' and udt_name='text')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='is_active' and udt_name='bool')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='quantity_available' and udt_name='int4')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='expires_at' and udt_name='timestamptz') then
    raise exception 'OROOD preflight failed: offers.expires_at must be timestamptz';
  end if;
end $$;

alter table public.stores add column if not exists owner_name text;
alter table public.stores add column if not exists whatsapp_number text;
alter table public.stores add column if not exists logo_url text;
alter table public.stores add column if not exists latitude double precision;
alter table public.stores add column if not exists longitude double precision;
alter table public.stores add column if not exists orood_schedule_v1 jsonb;
alter table public.stores add column if not exists active_product_image_limit integer not null default 50;

create or replace function public.orood_edit_store_v1(p_id text, p jsonb)
returns public.stores language plpgsql security definer set search_path=''
as $$
declare result public.stores;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p) is distinct from 'object'
     or nullif(trim(p->>'name'),'') is null or nullif(trim(p->>'area'),'') is null
     or nullif(trim(p->>'category'),'') is null
     or coalesce(p->>'workingDays','') !~ '^[0-6](,[0-6]){0,6}$'
     or coalesce(p->>'openTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or coalesce(p->>'closeTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or char_length(coalesce(p->>'name','')) > 100
     or char_length(coalesce(p->>'area','')) > 250
     or char_length(coalesce(p->>'ownerName','')) > 100
     or char_length(coalesce(p->>'description','')) > 1200
     or char_length(coalesce(p->>'phone','')) > 24
     or char_length(coalesce(p->>'whatsapp','')) > 24
     or char_length(coalesce(p->>'holidays','')) > 4096 then raise exception 'Invalid merchant profile'; end if;
  if (p ? 'latitude' or p ? 'longitude') then
    if p->'latitude'='null'::jsonb and p->'longitude'='null'::jsonb then
      null;
    elsif jsonb_typeof(p->'latitude') is distinct from 'number' or jsonb_typeof(p->'longitude') is distinct from 'number'
      or abs((p->>'latitude')::numeric)>90 or abs((p->>'longitude')::numeric)>180 then
      raise exception 'Invalid location';
    end if;
  end if;
  update public.stores set
    name=trim(p->>'name'), address_text=trim(p->>'area'), category=trim(p->>'category'), category_name=trim(p->>'category'),
    description=p->>'description', phone_or_whatsapp=p->>'phone', phone=p->>'phone',
    owner_name=p->>'ownerName', whatsapp_number=p->>'whatsapp',
    logo=case when p ? 'logoUrl' then nullif(p->>'logoUrl','') else logo end,
    cover_image=case when p ? 'coverImage' then nullif(p->>'coverImage','') else cover_image end,
    latitude=case when p ? 'latitude' then nullif(p->>'latitude','null')::double precision else latitude end,
    longitude=case when p ? 'longitude' then nullif(p->>'longitude','null')::double precision else longitude end,
    open_time=(p->>'openTime')::time, close_time=(p->>'closeTime')::time,
    is_open=coalesce((p->>'isOpen')::boolean,is_open),
    orood_schedule_v1=jsonb_build_object('days',p->>'workingDays','holidays',coalesce(p->>'holidays',''))
  where id=p_id and merchant_id=auth.uid() and approval_status in ('approved','pending_review') returning * into result;
  if not found then raise exception 'Store unavailable'; end if;
  return result;
end $$;
revoke all on function public.orood_edit_store_v1(text,jsonb) from public, anon;
grant execute on function public.orood_edit_store_v1(text,jsonb) to authenticated;

create or replace function public.orood_offer_quota_v1() returns trigger
language plpgsql security definer set search_path=''
as $$
declare cap integer; used integer;
begin
  if new.is_active is not true or nullif(trim(coalesce(new.image,'')),'') is null
     or (new.expires_at is not null and new.expires_at <= now()) then return new; end if;
  select coalesce(active_product_image_limit,50) into cap from public.stores where id=new.store_id;
  select count(*) into used from public.offers where store_id=new.store_id and is_active
    and nullif(trim(coalesce(image,'')),'') is not null
    and (expires_at is null or expires_at > now()) and id is distinct from new.id;
  if used >= cap then raise exception 'OROOD_IMAGE_QUOTA'; end if;
  return new;
end $$;
revoke all on function public.orood_offer_quota_v1() from public, anon;
drop trigger if exists orood_offer_quota_v1 on public.offers;
create trigger orood_offer_quota_v1 before insert or update of image,is_active,store_id,expires_at
  on public.offers for each row execute function public.orood_offer_quota_v1();

-- Extend the confirmed existing Storage policies to permit the app's store logo path.
-- Ownership remains tied to stores.merchant_id; admin access remains public.is_admin().
drop policy if exists "Store owners upload orood media" on storage.objects;
drop policy if exists "Store owners update orood media" on storage.objects;
create policy "Store owners upload orood media" on storage.objects for insert to authenticated
  with check (bucket_id='orood-media' and (public.is_admin() or exists(
    select 1 from public.stores s where s.id=split_part(name,'/',2) and s.merchant_id=auth.uid()
      and split_part(name,'/',1)='stores' and split_part(name,'/',3)=any(array['offers','cover','logo','banners']))));
create policy "Store owners update orood media" on storage.objects for update to authenticated
  using (bucket_id='orood-media' and (public.is_admin() or exists(
    select 1 from public.stores s where s.id=split_part(name,'/',2) and s.merchant_id=auth.uid()
      and split_part(name,'/',1)='stores')))
  with check (bucket_id='orood-media' and (public.is_admin() or exists(
    select 1 from public.stores s where s.id=split_part(name,'/',2) and s.merchant_id=auth.uid()
      and split_part(name,'/',1)='stores' and split_part(name,'/',3)=any(array['offers','cover','logo','banners']))));

-- Read-only expiry preview. Actual deactivation must run in a trusted server job.
create or replace function public.cleanup_expired_offers(p_dry_run boolean default true)
returns table(offer_id text, image_path text, would_deactivate boolean)
language plpgsql security definer set search_path=''
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_dry_run is not true then raise exception 'Cleanup mutation requires trusted server execution'; end if;
  return query select o.id,o.image,true from public.offers o
    where o.expires_at is not null and o.expires_at <= now() and o.is_active=true;
end $$;
revoke all on function public.cleanup_expired_offers(boolean) from public, anon;
grant execute on function public.cleanup_expired_offers(boolean) to authenticated;

select to_regprocedure('public.orood_edit_store_v1(text,jsonb)') as merchant_rpc,
       to_regprocedure('public.cleanup_expired_offers(boolean)') as expiry_preview_rpc;
commit;

-- Schedule only after trusted cleanup is deployed and dry-run reviewed.
-- Rollback: drop trigger orood_offer_quota_v1 on public.offers; drop function public.orood_offer_quota_v1();
-- Keep added columns and RPCs until application rollback is complete; no data rollback is required.
