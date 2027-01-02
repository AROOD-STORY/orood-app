-- OROOD consolidated incremental installation
-- REVIEW ONLY: do not run until 00-orood-schema-diagnostic.sql results confirm the UUID schema.
-- This file preserves rows, Auth users, ownership and existing RLS policies. It performs no deletes.

begin;

do $$
begin
  if to_regclass('public.stores') is null or to_regclass('public.offers') is null then
    raise exception 'OROOD preflight failed: public.stores and public.offers are required';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='id' and udt_name='uuid')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='merchant_id' and udt_name='uuid')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='id' and udt_name='uuid')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='store_id' and udt_name='uuid') then
    raise exception 'OROOD preflight failed: expected UUID stores/offers keys';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='quantity_available')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='offers' and column_name='expires_at') then
    raise exception 'OROOD preflight failed: quantity_available and expires_at are required';
  end if;
end $$;

alter table public.stores add column if not exists owner_name text;
alter table public.stores add column if not exists whatsapp_number text;
alter table public.stores add column if not exists logo_url text;
alter table public.stores add column if not exists latitude double precision;
alter table public.stores add column if not exists longitude double precision;
alter table public.stores add column if not exists orood_schedule_v1 jsonb;
alter table public.stores add column if not exists active_product_image_limit integer not null default 50;

create or replace function public.orood_edit_store_v1(p_id uuid, p jsonb)
returns public.stores
language plpgsql security definer set search_path=''
as $$
declare result public.stores;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p) is distinct from 'object'
     or nullif(trim(p->>'name'),'') is null
     or nullif(trim(p->>'area'),'') is null
     or nullif(trim(p->>'category'),'') is null
     or coalesce(p->>'workingDays','') !~ '^[0-6](,[0-6]){0,6}$'
     or coalesce(p->>'openTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or coalesce(p->>'closeTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or char_length(coalesce(p->>'name','')) > 100
     or char_length(coalesce(p->>'area','')) > 250
     or char_length(coalesce(p->>'description','')) > 1200 then
    raise exception 'Invalid merchant profile';
  end if;
  update public.stores set
    name=trim(p->>'name'), address_text=trim(p->>'area'), category_name=trim(p->>'category'),
    description=p->>'description', phone_or_whatsapp=p->>'phone', phone=p->>'phone',
    owner_name=p->>'ownerName', whatsapp_number=p->>'whatsapp',
    logo_url=case when p ? 'logoUrl' then nullif(p->>'logoUrl','') else logo_url end,
    cover_image=case when p ? 'coverImage' then nullif(p->>'coverImage','') else cover_image end,
    latitude=case when p ? 'latitude' then (p->>'latitude')::double precision else latitude end,
    longitude=case when p ? 'longitude' then (p->>'longitude')::double precision else longitude end,
    open_time=(p->>'openTime')::time, close_time=(p->>'closeTime')::time,
    is_open=coalesce((p->>'isOpen')::boolean,is_open),
    orood_schedule_v1=jsonb_build_object('days',p->>'workingDays','holidays',coalesce(p->>'holidays',''))
  where id=p_id and merchant_id=auth.uid() and approval_status in ('approved','pending_review')
  returning * into result;
  if not found then raise exception 'Store unavailable'; end if;
  return result;
end $$;
revoke all on function public.orood_edit_store_v1(uuid,jsonb) from public, anon;
grant execute on function public.orood_edit_store_v1(uuid,jsonb) to authenticated;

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

create or replace function public.cleanup_expired_offers(p_dry_run boolean default true)
returns table(offer_id uuid, image_path text, would_deactivate boolean)
language plpgsql security definer set search_path=''
as $$
declare row_data record;
begin
  for row_data in select id,image from public.offers where expires_at is not null and expires_at <= now() and is_active=true loop
    offer_id=row_data.id; image_path=row_data.image; would_deactivate=p_dry_run;
    if not p_dry_run then update public.offers set is_active=false where id=row_data.id and is_active=true and expires_at<=now(); end if;
    return next;
  end loop;
end $$;
revoke all on function public.cleanup_expired_offers(boolean) from public, anon;
grant execute on function public.cleanup_expired_offers(boolean) to authenticated;

select to_regprocedure('public.orood_edit_store_v1(uuid,jsonb)') as merchant_rpc,
       to_regprocedure('public.cleanup_expired_offers(boolean)') as expiry_rpc;
commit;

-- Schedule only after a separate trusted cleanup function is deployed and dry-run reviewed:
-- select cron.schedule('orood-expired-offers','*/15 * * * *',$$select public.cleanup_expired_offers(false);$$);
-- Rollback: drop trigger orood_offer_quota_v1 on public.offers; drop function public.orood_offer_quota_v1();
-- Keep the RPCs and added columns until application rollback is complete; no data rollback is required.
