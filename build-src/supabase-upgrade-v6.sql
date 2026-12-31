-- OROOD upgrade v6: additive schema for ratings, categories, banners, app settings, and read state.
-- Apply after v5 repairs. This migration is idempotent and preserves existing rows.
-- IDs in stores/offers/banners/notifications remain text. Category IDs are UUID.

create extension if not exists pgcrypto;

-- Store and offer fields used by current client screens; existing values are retained.
alter table public.stores add column if not exists logo_url text;
alter table public.stores add column if not exists latitude double precision;
alter table public.stores add column if not exists longitude double precision;
alter table public.stores add column if not exists is_open boolean not null default false;
alter table public.stores add column if not exists working_hours text;
alter table public.stores add column if not exists rating numeric(3,2) not null default 0;
alter table public.offers add column if not exists image text;
alter table public.offers add column if not exists image_url text;
alter table public.offers add column if not exists subtitle text;

-- Category registry keeps current text category_name fields compatible.
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null unique,
  image_url text,
  icon text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.categories add column if not exists image_url text;
alter table public.categories add column if not exists is_active boolean not null default true;
alter table public.categories add column if not exists created_at timestamptz not null default now();
alter table public.categories add column if not exists updated_at timestamptz not null default now();
insert into public.categories(name_ar,sort_order)
select distinct trim(v.name_ar),row_number() over(order by trim(v.name_ar))::integer
from (
  select category_name as name_ar from public.stores where nullif(trim(category_name),'') is not null
  union select category_name from public.offers where nullif(trim(category_name),'') is not null
) v
on conflict (name_ar) do nothing;

-- Add nullable UUID references without converting existing IDs or category text.
alter table public.stores add column if not exists category_id uuid references public.categories(id) on delete set null;
alter table public.offers add column if not exists category_id uuid references public.categories(id) on delete set null;
update public.stores s set category_id=c.id from public.categories c where s.category_id is null and c.name_ar=s.category_name;
update public.offers o set category_id=c.id from public.categories c where o.category_id is null and c.name_ar=o.category_name;

-- Real visitor ratings: verified customer account per store, one row per account/store.
create table if not exists public.store_ratings (
  id text primary key default ('rating_' || replace(gen_random_uuid()::text,'-','')),
  -- Store IDs have been UUID in the original schema and text in repaired installs.
  -- Keep this column text and validate ownership in the trigger so both schemas remain compatible.
  store_id text not null,
  customer_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '',
  is_visible boolean not null default true,
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id,customer_id)
);
create index if not exists store_ratings_store_created_idx on public.store_ratings(store_id,created_at desc);

create or replace function public.prevent_store_self_rating()
returns trigger language plpgsql security definer set search_path=public,auth as $$
begin
  if auth.uid() is null or new.customer_id <> auth.uid() then raise exception 'Customer identity mismatch'; end if;
  if not exists(select 1 from public.stores s where s.id::text=new.store_id) then raise exception 'Store not found'; end if;
  if exists(select 1 from public.stores s where s.id::text=new.store_id and s.merchant_id=auth.uid()) then raise exception 'Store owners cannot rate their own store'; end if;
  return new;
end $$;
drop trigger if exists prevent_store_self_rating on public.store_ratings;
create trigger prevent_store_self_rating before insert or update of store_id,customer_id on public.store_ratings for each row execute function public.prevent_store_self_rating();

create or replace function public.refresh_store_rating()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_store_id text;
begin
  v_store_id := case when tg_op='DELETE' then old.store_id else new.store_id end;
  update public.stores s set rating=coalesce((select round(avg(r.rating)::numeric,2) from public.store_ratings r where r.store_id=v_store_id and r.is_visible),0)
    where s.id::text=v_store_id;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
drop trigger if exists refresh_store_rating on public.store_ratings;
create trigger refresh_store_rating after insert or update or delete on public.store_ratings for each row execute function public.refresh_store_rating();

-- Banner presentation and scheduling. Existing banner columns and rows remain intact.
alter table public.banners add column if not exists display_mode text not null default 'image_only' check (display_mode in ('image_only','image_price'));
alter table public.banners add column if not exists placement text not null default 'large' check (placement in ('large','strip'));
alter table public.banners add column if not exists starts_at timestamptz;
alter table public.banners add column if not exists ends_at timestamptz;
alter table public.banners add column if not exists show_price boolean not null default false;
alter table public.banners add column if not exists show_discount boolean not null default true;
alter table public.banners add column if not exists price_position text not null default 'bottom_start';
alter table public.banners add column if not exists discount_position text not null default 'top_end';
alter table public.banners add column if not exists text_color text not null default '#ffffff';
alter table public.banners add column if not exists image_fit text not null default 'contain';

-- Notifications must be filtered at the table boundary as well as in the client.
-- Keep existing insert/update policies, replacing only broad read policies when present.
drop policy if exists "Users can view notifications" on public.notifications;
drop policy if exists "Read announcements and own store notices" on public.app_notifications;
drop policy if exists "Read live notifications" on public.notifications;
drop policy if exists "Read live notifications" on public.notifications;
drop policy if exists orood_authenticated_customer_notifications on public.notifications;
drop policy if exists orood_public_notifications on public.notifications;
drop policy if exists orood_merchant_notifications on public.notifications;
drop policy if exists orood_read_notifications on public.notifications;
drop policy if exists orood_notifications_read on public.notifications;
create policy orood_notifications_read on public.notifications for select to anon,authenticated using (
  audience='all'
  or ((select public.is_admin()))
  or (audience='customer' and ((select auth.uid()) is null or not exists(select 1 from public.stores s where s.merchant_id=(select auth.uid()))))
  or (audience='merchant' and exists(select 1 from public.stores s where s.merchant_id=(select auth.uid()) and (store_id is null or store_id::text=s.id::text)))
);

-- Notifications are audience-filtered by the existing notifications RLS policies.
-- Per-user receipt rows contain no message body and cannot expose other audiences.
create table if not exists public.notification_reads (
  notification_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(notification_id,user_id)
);
create index if not exists notification_reads_user_read_idx on public.notification_reads(user_id,read_at desc);

-- app_settings was introduced by supabase-migration-notifications.sql. Create compatibly if absent.
create table if not exists public.app_settings (
  setting_key text primary key,
  setting_value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

-- RLS remains enabled. Admin has full control; authenticated visitors may manage only their own rating/read state.
alter table public.categories enable row level security;
alter table public.store_ratings enable row level security;
alter table public.notification_reads enable row level security;
alter table public.app_settings enable row level security;
alter table public.banners enable row level security;

grant select on public.categories to anon,authenticated;
grant insert,update,delete on public.categories to authenticated;
grant select,insert,update,delete on public.store_ratings to authenticated;
grant select,insert,update,delete on public.notification_reads to authenticated;
grant select,insert,update on public.app_settings to authenticated;
grant select,insert,update,delete on public.banners to authenticated;

drop policy if exists "Public can view categories" on public.categories;
drop policy if exists orood_categories_read on public.categories;
create policy orood_categories_read on public.categories for select to anon,authenticated using (is_active or (select public.is_admin()));
drop policy if exists orood_categories_admin_write on public.categories;
create policy orood_categories_admin_write on public.categories for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists orood_ratings_read on public.store_ratings;
create policy orood_ratings_read on public.store_ratings for select to anon,authenticated using (is_visible or customer_id=(select auth.uid()) or (select public.is_admin()));
drop policy if exists orood_ratings_customer_insert on public.store_ratings;
create policy orood_ratings_customer_insert on public.store_ratings for insert to authenticated with check (customer_id=(select auth.uid()));
drop policy if exists orood_ratings_owner_update on public.store_ratings;
create policy orood_ratings_owner_update on public.store_ratings for update to authenticated using (customer_id=(select auth.uid()) or (select public.is_admin())) with check ((customer_id=(select auth.uid())) or (select public.is_admin()));
drop policy if exists orood_ratings_owner_delete on public.store_ratings;
create policy orood_ratings_owner_delete on public.store_ratings for delete to authenticated using (customer_id=(select auth.uid()) or (select public.is_admin()));

drop policy if exists orood_notification_reads_own on public.notification_reads;
create policy orood_notification_reads_own on public.notification_reads for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()) and exists(select 1 from public.notifications n where n.id::text=notification_id));

drop policy if exists orood_app_settings_read on public.app_settings;
create policy orood_app_settings_read on public.app_settings for select to anon,authenticated using (setting_key='support_phone' or (select public.is_admin()));
drop policy if exists orood_app_settings_admin on public.app_settings;
create policy orood_app_settings_admin on public.app_settings for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Public can view active banners" on public.banners;
drop policy if exists orood_public_active_banners on public.banners;
drop policy if exists orood_banners_public_scheduled on public.banners;
create policy orood_banners_public_scheduled on public.banners for select to anon,authenticated using (is_active and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()));
drop policy if exists "Admin can manage banners" on public.banners;
drop policy if exists orood_admin_all_banners on public.banners;
drop policy if exists orood_banners_admin_manage on public.banners;
create policy orood_banners_admin_manage on public.banners for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Refresh ratings immediately for existing data, without deleting or changing rating rows.
update public.stores s set rating=coalesce((select round(avg(r.rating)::numeric,2) from public.store_ratings r where r.store_id=s.id and r.is_visible),0);

-- Realtime publication is additive and guarded for installations without the publication.
do $$ declare v_table text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach v_table in array array['categories','store_ratings','notification_reads'] loop
      if to_regclass('public.'||v_table) is not null and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=v_table) then
        execute format('alter publication supabase_realtime add table public.%I',v_table);
      end if;
    end loop;
  end if;
end $$;
notify pgrst,'reload schema';




