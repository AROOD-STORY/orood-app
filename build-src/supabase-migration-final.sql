-- Final Supabase hardening for عروض. Run after the existing schema/migrations.
-- This migration is idempotent and keeps Supabase as the only live data source.

create extension if not exists "pgcrypto";

alter table public.stores add column if not exists cover_image text;
alter table public.stores add column if not exists category_name text not null default 'عام';
alter table public.stores add column if not exists description text not null default '';
alter table public.stores add column if not exists phone_or_whatsapp text not null default '';
alter table public.stores add column if not exists approval_status text not null default 'pending_review';
alter table public.stores add column if not exists is_active boolean not null default true;
alter table public.stores add column if not exists approved_at timestamptz;
alter table public.stores add column if not exists activated_at timestamptz;
alter table public.stores add column if not exists open_time time not null default '08:00'::time;
alter table public.stores add column if not exists close_time time not null default '23:00'::time;
alter table public.offers add column if not exists category_name text not null default '';
alter table public.offers add column if not exists discount_percent integer not null default 0;
alter table public.offers add column if not exists expires_at timestamptz;
alter table public.banners add column if not exists description text not null default '';
alter table public.banners add column if not exists discount_percent integer not null default 0;
alter table public.banners add column if not exists category_name text not null default '';
alter table public.banners add column if not exists emoji text not null default '🛍️';
alter table public.banners add column if not exists old_price numeric(12,2);
alter table public.banners add column if not exists new_price numeric(12,2);
alter table public.banners add column if not exists offer_id uuid references public.offers(id) on delete set null;

update public.offers
set discount_percent = greatest(0, least(100, round((1 - new_price / nullif(old_price, 0)) * 100)::integer))
where old_price > 0;

do $$ begin
  alter table public.stores drop constraint if exists stores_approval_status_check;
  alter table public.stores add constraint stores_approval_status_check
    check (approval_status in ('pending_review','approved','rejected','suspended'));
exception when duplicate_object then null;
end $$;

-- Public media bucket. Paths are stores/{storeId}/{offers|cover|banners}/{uuid}.jpg.
insert into storage.buckets(id, name, public) values ('orood-media','orood-media',true)
on conflict (id) do update set public=true;

drop policy if exists "Public can view orood media" on storage.objects;
create policy "Public can view orood media" on storage.objects
  for select to anon, authenticated using (bucket_id='orood-media');

drop policy if exists "Store owners upload orood media" on storage.objects;
create policy "Store owners upload orood media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id='orood-media' and
    (
      (select public.is_admin()) or
      exists (
        select 1 from public.stores s
        where s.id::text=(storage.foldername(name))[2]
          and s.merchant_id=(select auth.uid())
      )
    )
  );

drop policy if exists "Store owners update orood media" on storage.objects;
create policy "Store owners update orood media" on storage.objects
  for update to authenticated using (
    bucket_id='orood-media' and
    ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=(storage.foldername(name))[2] and s.merchant_id=(select auth.uid())))
  ) with check (bucket_id='orood-media');

drop policy if exists "Store owners delete orood media" on storage.objects;
create policy "Store owners delete orood media" on storage.objects
  for delete to authenticated using (
    bucket_id='orood-media' and
    ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=(storage.foldername(name))[2] and s.merchant_id=(select auth.uid())))
  );

-- Admin can remove notifications; merchants can only send through existing policies.
grant delete on public.notifications to authenticated;
drop policy if exists "Admins delete notifications" on public.notifications;
create policy "Admins delete notifications" on public.notifications for delete to authenticated
  using ((select public.is_admin()));
drop policy if exists "Admins insert notifications" on public.notifications;
create policy "Admins insert notifications" on public.notifications for insert to authenticated
  with check ((select public.is_admin()));

-- The browser only receives approved stores and live, unexpired offers.
drop policy if exists "Public can view approved stores" on public.stores;
create policy "Public can view approved stores" on public.stores for select to anon, authenticated
  using (approval_status='approved' and is_active=true);
drop policy if exists "Public can view approved active offers" on public.offers;
create policy "Public can view approved active offers" on public.offers for select to anon, authenticated
  using (is_active=true and quantity_available>0 and (expires_at is null or expires_at>now())
    and exists(select 1 from public.stores s where s.id=store_id and s.approval_status='approved' and s.is_active=true));
drop policy if exists "Admins manage offers" on public.offers;
create policy "Admins manage offers" on public.offers for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "Admins manage stores" on public.stores;
create policy "Admins manage stores" on public.stores for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "Admins manage banners" on public.banners;
create policy "Admins manage banners" on public.banners for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Publish every live table for cross-device updates.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    foreach t in array array['stores','offers','banners','notifications'] loop
      if to_regclass('public.'||t) is not null and not exists (
        select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t
      ) then execute format('alter publication supabase_realtime add table public.%I',t); end if;
    end loop;
  end if;
end $$;
