-- OROOD additive repair migration. Safe to run repeatedly; preserves tables and rows.
create extension if not exists pgcrypto;
do $$ begin
  if to_regclass('public.stores') is null then raise exception 'public.stores is required'; end if;
  alter table public.stores add column if not exists address_text text;
  alter table public.stores add column if not exists latitude double precision;
  alter table public.stores add column if not exists longitude double precision;
  alter table public.stores add column if not exists is_open boolean not null default false;
end $$;
create or replace function public.is_orood_admin()
returns boolean language sql stable security definer set search_path=public,auth as $$
  select auth.uid() is not null and lower(coalesce(auth.jwt()->>'email',''))='mhtdwn70@gmail.com'
    and (lower(coalesce(auth.jwt()->>'email_verified',''))='true' or nullif(auth.jwt()->>'email_confirmed_at','') is not null
      or exists(select 1 from auth.users u where u.id=auth.uid() and coalesce(u.email_confirmed_at,u.confirmed_at) is not null));
$$;
revoke all on function public.is_orood_admin() from public;
grant execute on function public.is_orood_admin() to authenticated;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public,auth as $$ select public.is_orood_admin(); $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
drop function if exists public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text);
drop function if exists public.submit_store_application(text,text,text,text,text,text,double precision,double precision,text);
create or replace function public.submit_store_application(
  p_address_text text, p_category_name text, p_cover_image text default null, p_description text default null,
  p_latitude double precision default null, p_longitude double precision default null, p_name text default null,
  p_owner_name text default null, p_phone text default null)
returns text language plpgsql security definer set search_path=public,auth as $$
declare v_user_id uuid:=auth.uid(); v_store_id text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if nullif(trim(p_name),'') is null or nullif(trim(p_owner_name),'') is null or nullif(trim(p_category_name),'') is null
     or nullif(trim(p_address_text),'') is null or nullif(trim(p_phone),'') is null then raise exception 'Required store application fields are missing'; end if;
  if exists(select 1 from public.stores where merchant_id=v_user_id) then raise exception 'This account already has a store application'; end if;
  v_store_id := 'store_' || replace(gen_random_uuid()::text,'-','');
  insert into public.stores(id,merchant_id,owner_name,owner_email,name,category_name,category,address_text,city,district,description,phone_or_whatsapp,phone,latitude,longitude,is_open,approval_status,is_active,cover_image,open_time,close_time,created_at)
  values(v_store_id,v_user_id,p_owner_name,coalesce(auth.jwt()->>'email',''),p_name,p_category_name,p_category_name,p_address_text,coalesce(nullif(split_part(p_address_text,' · ',1),''),p_address_text),nullif(split_part(p_address_text,' · ',2),''),coalesce(p_description,''),p_phone,p_phone,p_latitude,p_longitude,false,'pending_review',true,p_cover_image,'00:00','23:59',now());
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) to authenticated;
drop function if exists public.admin_review_store(text,text);
drop function if exists public.admin_review_store(uuid,text);
create or replace function public.admin_review_store(p_store_id text,p_decision text) returns void language plpgsql security definer set search_path=public,auth as $$
begin
  if not public.is_orood_admin() then raise exception 'Admin access required'; end if;
  if p_decision not in ('approved','rejected','suspended') then raise exception 'Invalid decision'; end if;
  update public.stores set approval_status=p_decision,is_active=(p_decision='approved'),status=case when p_decision='approved' then 'approved' when p_decision='suspended' then 'suspended' else 'rejected' end,approved_at=case when p_decision='approved' then coalesce(approved_at,now()) else null end,activated_at=case when p_decision='approved' then coalesce(activated_at,now()) else null end where id=p_store_id and (approval_status='pending_review' or p_decision='suspended' or (approval_status='suspended' and p_decision='approved'));
  if not found then raise exception 'Store cannot be reviewed'; end if;
end $$;
revoke all on function public.admin_review_store(text,text) from public;
grant execute on function public.admin_review_store(text,text) to authenticated;
do $$ declare t text; p text; begin
  foreach t in array array['stores','offers','banners','notifications','app_settings'] loop
    if to_regclass('public.'||t) is not null then execute format('alter table public.%I enable row level security',t); for p in select policyname from pg_policies where schemaname='public' and tablename=t and policyname like 'orood_%' loop execute format('drop policy if exists %I on public.%I',p,t); end loop; end if;
  end loop;
end $$;
create policy orood_admin_all_stores on public.stores for all to authenticated using(public.is_orood_admin()) with check(public.is_orood_admin());
create policy orood_public_approved_stores on public.stores for select to anon,authenticated using(approval_status='approved' and coalesce(is_active,true));
create policy orood_merchant_own_store on public.stores for select to authenticated using(merchant_id=auth.uid());
create policy orood_merchant_pending_insert on public.stores for insert to authenticated with check(merchant_id=auth.uid() and approval_status='pending_review');
create policy orood_merchant_store_update on public.stores for update to authenticated using(merchant_id=auth.uid() and approval_status='approved') with check(merchant_id=auth.uid() and approval_status='approved');
do $$ begin
  if to_regclass('public.offers') is not null then execute 'create policy orood_admin_all_offers on public.offers for all to authenticated using(public.is_orood_admin()) with check(public.is_orood_admin())'; execute 'create policy orood_public_active_offers on public.offers for select to anon,authenticated using(is_active=true and coalesce(quantity_available,0)>0 and (expires_at is null or expires_at>now()) and exists(select 1 from public.stores s where s.id=store_id and s.approval_status=''approved'' and coalesce(s.is_active,true)))'; execute 'create policy orood_merchant_own_offers on public.offers for all to authenticated using(exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=auth.uid() and s.approval_status=''approved'')) with check(exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=auth.uid() and s.approval_status=''approved''))'; end if;
  if to_regclass('public.banners') is not null then execute 'create policy orood_admin_all_banners on public.banners for all to authenticated using(public.is_orood_admin()) with check(public.is_orood_admin())'; execute 'create policy orood_public_active_banners on public.banners for select to anon,authenticated using(is_active=true)'; end if;
  if to_regclass('public.notifications') is not null then execute 'create policy orood_admin_all_notifications on public.notifications for all to authenticated using(public.is_orood_admin()) with check(public.is_orood_admin())'; execute 'create policy orood_public_notifications on public.notifications for select to anon,authenticated using(audience in (''all'',''customer''))'; end if;
  if to_regclass('public.app_settings') is not null then execute 'create policy orood_admin_all_settings on public.app_settings for all to authenticated using(public.is_orood_admin()) with check(public.is_orood_admin())'; execute 'create policy orood_public_support_setting on public.app_settings for select to anon,authenticated using(key=''support_phone'')'; end if;
end $$;
grant select on public.stores to anon,authenticated; grant select,insert,update,delete on public.stores to authenticated;
do $$ begin if to_regclass('public.offers') is not null then execute 'grant select on public.offers to anon,authenticated'; execute 'grant insert,update,delete on public.offers to authenticated'; end if; if to_regclass('public.banners') is not null then execute 'grant select on public.banners to anon,authenticated'; execute 'grant insert,update,delete on public.banners to authenticated'; end if; if to_regclass('public.notifications') is not null then execute 'grant select on public.notifications to anon,authenticated'; execute 'grant insert,update,delete on public.notifications to authenticated'; end if; if to_regclass('public.app_settings') is not null then execute 'grant select on public.app_settings to anon,authenticated'; execute 'grant insert,update,delete on public.app_settings to authenticated'; end if; end $$;
do $$ declare t text; begin if exists(select 1 from pg_publication where pubname='supabase_realtime') then foreach t in array array['stores','offers','banners','notifications'] loop if to_regclass('public.'||t) is not null and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then execute format('alter publication supabase_realtime add table public.%I',t); end if; end loop; end if; end $$;
notify pgrst,'reload schema';
