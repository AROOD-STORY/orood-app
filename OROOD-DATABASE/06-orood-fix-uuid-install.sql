-- OROOD-FIX UUID-compatible installation package. Review first; no statements run automatically.
-- 1) Read-only preflight
select current_database(), current_user, to_regclass('public.stores'), to_regclass('public.offers'), to_regclass('storage.objects');
select table_name,column_name,udt_name,is_nullable from information_schema.columns
 where table_schema='public' and table_name in ('stores','offers') order by table_name,ordinal_position;
select p.oid::regprocedure as signature, pg_get_function_result(p.oid), p.prosecdef
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('update_merchant_store','orood_edit_store_v1','cleanup_expired_offers','is_admin');

-- 2) Incremental merchant fields (execute only after preflight confirms canonical UUID schema)
alter table public.stores add column if not exists whatsapp_number text;
alter table public.stores add column if not exists orood_schedule_v1 jsonb;
alter table public.stores add column if not exists active_product_image_limit integer not null default 50;
alter table public.stores add column if not exists logo_url text;

-- 3) Merchant edit RPC for UUID stores. It preserves existing legacy RPC behavior.
create or replace function public.orood_edit_store_v1(p_id uuid,p jsonb)
returns public.stores language plpgsql security definer set search_path='' as $$
declare s public.stores%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into s from public.stores where id=p_id and merchant_id=auth.uid()
   and approval_status in ('approved','pending_review') for update;
 if not found then raise exception 'Store unavailable'; end if;
 update public.stores set
   name=coalesce(nullif(trim(p->>'name'),''),name),
   address_text=coalesce(nullif(trim(p->>'area'),''),address_text),
   description=coalesce(p->>'description',description),
   category_name=coalesce(nullif(trim(p->>'category'),''),category_name),
   phone_or_whatsapp=coalesce(p->>'phone',phone_or_whatsapp),
   phone=coalesce(p->>'phone',phone),
   owner_name=coalesce(p->>'ownerName',owner_name),
   whatsapp_number=coalesce(p->>'whatsapp',whatsapp_number),
   logo_url=case when p ? 'logoUrl' then nullif(p->>'logoUrl','') else logo_url end,
   cover_image=case when p ? 'coverImage' then nullif(p->>'coverImage','') else cover_image end,
   latitude=case when p ? 'latitude' then (p->>'latitude')::double precision else latitude end,
   longitude=case when p ? 'longitude' then (p->>'longitude')::double precision else longitude end,
   open_time=coalesce((p->>'openTime')::time,open_time), close_time=coalesce((p->>'closeTime')::time,close_time),
   is_open=coalesce((p->>'isOpen')::boolean,is_open),
   orood_schedule_v1=jsonb_build_object('days',coalesce(p->>'workingDays','0,1,2,3,4,5,6'),'holidays',coalesce(p->>'holidays',''))
 where id=p_id and merchant_id=auth.uid() returning * into s;
 return s;
end $$;
revoke all on function public.orood_edit_store_v1(uuid,jsonb) from public,anon;
grant execute on function public.orood_edit_store_v1(uuid,jsonb) to authenticated;

-- 4) Quota trigger, default 50 active offer images per store. Admin changes the store limit.
create or replace function public.orood_offer_quota_uuid_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare cap integer; used integer;
begin
 if new.is_active is not true or nullif(trim(coalesce(new.image,'')),'') is null
    or (new.expires_at is not null and new.expires_at<=now()) then return new; end if;
 select coalesce(active_product_image_limit,50) into cap from public.stores where id=new.store_id;
 select count(*) into used from public.offers where store_id=new.store_id and is_active
  and nullif(trim(coalesce(image,'')),'') is not null and (expires_at is null or expires_at>now()) and id is distinct from new.id;
 if used>=cap then raise exception 'OROOD_IMAGE_QUOTA'; end if; return new;
end $$;
drop trigger if exists orood_offer_quota_uuid_v1 on public.offers;
create trigger orood_offer_quota_uuid_v1 before insert or update of image,is_active,store_id,expires_at
 on public.offers for each row execute function public.orood_offer_quota_uuid_v1();

-- 5) Verification and cleanup dry run
select to_regclass('public.stores'),to_regclass('public.offers'),to_regprocedure('public.orood_edit_store_v1(uuid,jsonb)');
select count(*) as expired_rows,count(*) filter(where nullif(trim(coalesce(image,'')),'') is not null) as with_image
 from public.offers where expires_at is not null and expires_at<=now();
-- Schedule only after review: select cron.schedule('orood-expired-offers','*/15 * * * *',$$select public.cleanup_expired_offers(false);$$);
-- Rollback: drop trigger orood_offer_quota_uuid_v1 on public.offers; drop function public.orood_offer_quota_uuid_v1();
-- Revert added columns only after confirming no application code depends on them.
