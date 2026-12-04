-- Run after the other Supabase migrations to keep merchant and admin access
-- tied directly to Auth users and store records.
alter table public.stores add column if not exists owner_name text not null default '';
alter table public.stores add column if not exists owner_email text not null default '';
alter table public.stores add column if not exists merchant_id uuid;

do $$
declare fk record;
begin
  for fk in
    select conname from pg_constraint
    where conrelid='public.stores'::regclass and contype='f'
      and conkey=array[(select attnum from pg_attribute where attrelid='public.stores'::regclass and attname='merchant_id')]
  loop
    execute format('alter table public.stores drop constraint %I', fk.conname);
  end loop;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.stores'::regclass and contype='f'
      and confrelid='auth.users'::regclass
      and conkey=array[(select attnum from pg_attribute where attrelid='public.stores'::regclass and attname='merchant_id')]
  ) then
    alter table public.stores add constraint stores_merchant_auth_user_fkey
      foreign key (merchant_id) references auth.users(id) on delete set null;
  end if;
end $$;

create or replace function public.is_admin()
returns boolean language plpgsql stable security definer
set search_path = '' set row_security = off
as $$
declare v_email text := lower(coalesce(auth.jwt()->>'email','')); v_allowed boolean := false;
begin
  if v_email='admin@orood.app' then return true; end if;
  if to_regclass('public.app_settings') is null then return false; end if;
  execute $query$
    select exists (
      select 1 from public.app_settings setting
      cross join lateral regexp_split_to_table(
        replace(replace(replace(lower(setting.setting_value), '[', ''), ']', ''), '"', ''),
        '[,;[:space:]]+'
      ) configured_email
      where setting.setting_key in ('admin_email','admin_emails')
        and btrim(configured_email)= $1
    )
  $query$ into v_allowed using v_email;
  return coalesce(v_allowed,false);
end $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon,authenticated;

create or replace function public.submit_store_application(
  p_name text, p_owner_name text, p_category_name text, p_address_text text, p_description text,
  p_phone text, p_latitude double precision, p_longitude double precision
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_store_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  insert into public.stores(merchant_id,owner_name,owner_email,name,category_name,address_text,description,phone_or_whatsapp,latitude,longitude,is_open,approval_status)
    values(v_user_id,p_owner_name,coalesce(auth.jwt()->>'email',''),p_name,p_category_name,p_address_text,p_description,p_phone,p_latitude,p_longitude,false,'pending_review')
    returning id into v_store_id;
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision) from public;
grant execute on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision) to authenticated;

create or replace function public.submit_store_application(
  p_name text, p_owner_name text, p_category_name text, p_address_text text, p_description text,
  p_phone text, p_latitude double precision, p_longitude double precision,
  p_cover_image text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_store_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  insert into public.stores(merchant_id,owner_name,owner_email,name,category_name,address_text,description,phone_or_whatsapp,latitude,longitude,is_open,approval_status,cover_image)
    values(v_user_id,p_owner_name,coalesce(auth.jwt()->>'email',''),p_name,p_category_name,p_address_text,p_description,p_phone,p_latitude,p_longitude,false,'pending_review',p_cover_image)
    returning id into v_store_id;
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text) to authenticated;

drop policy if exists "Merchant or admin can view stores" on public.stores;
create policy "Merchant or admin can view stores" on public.stores for select to authenticated
  using (merchant_id=(select auth.uid()) or (select public.is_admin()));
drop policy if exists "Merchant can update own store settings" on public.stores;
create policy "Merchant can update own store settings" on public.stores for update to authenticated
  using (merchant_id=(select auth.uid()) or (select public.is_admin()))
  with check (merchant_id=(select auth.uid()) or (select public.is_admin()));
