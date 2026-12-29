-- OROOD strict security lock. Run after the project schema migrations.
-- The sole administrator is the verified Google account mhtdwn70@gmail.com.

create or replace function public.is_orood_admin()
returns boolean language sql stable security definer set search_path = public, auth set row_security = off
as $$
  select auth.uid() is not null
    and lower(coalesce(auth.jwt()->>'email','')) = 'mhtdwn70@gmail.com'
    and (lower(coalesce(auth.jwt()->>'email_verified',''))='true'
      or nullif(auth.jwt()->>'email_confirmed_at','') is not null
      or exists(select 1 from auth.users u where u.id=auth.uid() and coalesce(u.email_confirmed_at,u.confirmed_at) is not null));
$$;
revoke all on function public.is_orood_admin() from public;
grant execute on function public.is_orood_admin() to authenticated;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public, auth as $$ select public.is_orood_admin(); $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Match the named RPC payload sent by supabase.js; the caller cannot choose owner ID.
drop function if exists public.submit_store_application(text,text,text,text,text,double precision,double precision);
drop function if exists public.submit_store_application(text,text,text,text,text,text,double precision,double precision);
drop function if exists public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text);
create or replace function public.submit_store_application(
  p_address_text text, p_category_name text, p_cover_image text default null,
  p_description text default null, p_latitude double precision default null,
  p_longitude double precision default null, p_name text default null,
  p_owner_name text default null, p_phone text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := auth.uid(); v_store_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if nullif(trim(p_name),'') is null or nullif(trim(p_owner_name),'') is null or nullif(trim(p_category_name),'') is null or nullif(trim(p_address_text),'') is null or nullif(trim(p_description),'') is null or nullif(trim(p_phone),'') is null then raise exception 'Required store application fields are missing'; end if;
  if exists(select 1 from public.stores where merchant_id=v_user_id) then raise exception 'This account already has a store application'; end if;
  insert into public.stores(merchant_id,owner_name,owner_email,name,category_name,address_text,description,phone_or_whatsapp,latitude,longitude,is_open,approval_status,cover_image)
  values(v_user_id,p_owner_name,coalesce(auth.jwt()->>'email',''),p_name,p_category_name,p_address_text,p_description,p_phone,p_latitude,p_longitude,false,'pending_review',p_cover_image)
  returning id into v_store_id;
  return v_store_id;
end $$;

create or replace function public.submit_store_application(
  p_name text,p_owner_name text,p_category_name text,p_address_text text,
  p_description text,p_phone text,p_latitude double precision,p_longitude double precision,
  p_cover_image text
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  return public.submit_store_application(p_address_text,p_category_name,p_cover_image,p_description,p_latitude,p_longitude,p_name,p_owner_name,p_phone);
end $$;

do $$ begin if to_regclass('public.categories') is not null then
  drop policy if exists orood_admin_all_categories on public.categories;
  create policy orood_admin_all_categories on public.categories for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
  drop policy if exists orood_public_categories on public.categories;
  create policy orood_public_categories on public.categories for select to anon,authenticated using (true);
end if; end $$;
revoke all on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) to authenticated;
revoke all on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text) to authenticated;

create or replace function public.admin_review_store(p_store_id uuid, p_decision text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_orood_admin() then raise exception 'Admin access required'; end if;
  if p_decision not in ('approved','rejected','suspended') then raise exception 'Invalid decision'; end if;
  update public.stores set approval_status=p_decision,is_active=(p_decision='approved'),approved_at=case when p_decision='approved' then coalesce(approved_at,now()) else null end where id=p_store_id and (approval_status='pending_review' or p_decision='suspended' or (approval_status='suspended' and p_decision='approved'));
  if not found then raise exception 'Store cannot be reviewed'; end if;
end $$;
revoke all on function public.admin_review_store(uuid,text) from public;
grant execute on function public.admin_review_store(uuid,text) to authenticated;

-- Enable RLS and remove permissive policies on known application tables.
do $$ declare t text; p record; begin
  foreach t in array array['stores','offers','banners','notifications','app_notifications','app_settings','categories','profiles'] loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I enable row level security',t);
      for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
        execute format('drop policy if exists %I on public.%I',p.policyname,t);
      end loop;
    end if;
  end loop;
end $$;

-- All policies on the covered tables are replaced below so no legacy policy can
-- broaden access through PostgreSQL's permissive-policy OR behavior.
drop policy if exists orood_admin_all_stores on public.stores;
create policy orood_admin_all_stores on public.stores for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
drop policy if exists orood_public_approved_stores on public.stores;
create policy orood_public_approved_stores on public.stores for select to anon,authenticated using (approval_status='approved' and coalesce(is_active,true));
drop policy if exists orood_merchant_own_store on public.stores;
create policy orood_merchant_own_store on public.stores for select to authenticated using (merchant_id=auth.uid());
drop policy if exists orood_merchant_pending_insert on public.stores;
create policy orood_merchant_pending_insert on public.stores for insert to authenticated with check (merchant_id=auth.uid() and approval_status='pending_review');
drop policy if exists orood_merchant_store_update on public.stores;
create policy orood_merchant_store_update on public.stores for update to authenticated using (merchant_id=auth.uid() and approval_status='approved') with check (merchant_id=auth.uid() and approval_status='approved');

-- Stores: public approved reads, owner reads, pending-only applications, approved owner updates.
drop policy if exists orood_admin_all_offers on public.offers;
create policy orood_admin_all_offers on public.offers for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
drop policy if exists orood_public_active_offers on public.offers;
create policy orood_public_active_offers on public.offers for select to anon,authenticated using (is_active=true and quantity_available>0 and exists(select 1 from public.stores s where s.id=store_id and s.approval_status='approved' and coalesce(s.is_active,true)));
drop policy if exists orood_merchant_own_offers on public.offers;
create policy orood_merchant_own_offers on public.offers for all to authenticated using (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=auth.uid() and s.approval_status='approved')) with check (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=auth.uid() and s.approval_status='approved'));

-- Banners.
drop policy if exists orood_admin_all_banners on public.banners;
create policy orood_admin_all_banners on public.banners for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
drop policy if exists orood_public_active_banners on public.banners;
create policy orood_public_active_banners on public.banners for select to anon,authenticated using (is_active=true);

-- Notifications may be named notifications or app_notifications across project migrations.
do $$ declare t text; begin
  foreach t in array array['notifications','app_notifications'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists %I on public.%I','orood_admin_all_'||t,t);
      execute format('drop policy if exists %I on public.%I','orood_read_'||t,t);
      execute format('drop policy if exists %I on public.%I','orood_public_anon_'||t,t);
      execute format('create policy %I on public.%I for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin())','orood_admin_all_'||t,t);
      execute format('drop policy if exists %I on public.%I','orood_public_'||t,t);
      execute format('create policy %I on public.%I for select to anon using (audience in (''all'',''customer''))','orood_public_anon_'||t,t);
      execute format('create policy %I on public.%I for select to authenticated using (audience in (''all'',''customer'') or (audience=''merchant'' and store_id is not null and exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=auth.uid())))','orood_read_'||t,t);
    end if;
  end loop;
end $$;

-- Settings are admin-only for writes; public support phone may be read.
do $$ begin if to_regclass('public.app_settings') is not null then
  drop policy if exists orood_admin_all_settings on public.app_settings;
  create policy orood_admin_all_settings on public.app_settings for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
  drop policy if exists orood_public_settings on public.app_settings;
  create policy orood_public_settings on public.app_settings for select to anon,authenticated using (key='support_phone');
end if; end $$;

-- Profiles, if present, are private to the single admin.
do $$ begin if to_regclass('public.profiles') is not null then
  drop policy if exists orood_admin_all_profiles on public.profiles;
  drop policy if exists orood_own_profile on public.profiles;
  create policy orood_own_profile on public.profiles for all to authenticated using (id=auth.uid()) with check (id=auth.uid());
  create policy orood_admin_all_profiles on public.profiles for all to authenticated using (public.is_orood_admin()) with check (public.is_orood_admin());
end if; end $$;

grant select on public.stores,public.offers,public.banners to anon,authenticated;
grant select,insert,update,delete on public.stores,public.offers,public.banners to authenticated;
do $$ begin
  if to_regclass('public.categories') is not null then execute 'grant select on public.categories to anon,authenticated'; end if;
  if to_regclass('public.notifications') is not null then execute 'grant select on public.notifications to anon,authenticated'; execute 'grant insert,update,delete on public.notifications to authenticated'; end if;
  if to_regclass('public.app_notifications') is not null then execute 'grant select on public.app_notifications to anon,authenticated'; execute 'grant insert,update,delete on public.app_notifications to authenticated'; end if;
  if to_regclass('public.app_settings') is not null then execute 'grant select on public.app_settings to anon,authenticated'; execute 'grant insert,update,delete on public.app_settings to authenticated'; end if;
  if to_regclass('public.profiles') is not null then execute 'grant select,insert,update,delete on public.profiles to authenticated'; end if;
end $$;

-- Publish live tables when they exist.
do $$ declare t text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach t in array array['stores','offers','banners','notifications','app_notifications'] loop
      if to_regclass('public.'||t) is not null and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime add table public.%I',t);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
