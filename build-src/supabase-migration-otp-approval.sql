-- Run after supabase-schema.sql. Safe to run again.
alter table public.profiles add column if not exists email text;
alter table public.stores add column if not exists category_name text not null default 'عام';
alter table public.stores add column if not exists description text;
alter table public.stores add column if not exists phone_or_whatsapp text;
alter table public.stores add column if not exists approval_status text;
alter table public.stores add column if not exists approved_at timestamptz;
alter table public.stores add column if not exists rejection_note text;
alter table public.stores add column if not exists open_time time not null default '08:00'::time;
alter table public.stores add column if not exists close_time time not null default '23:00'::time;
alter table public.stores add column if not exists is_active boolean not null default true;
alter table public.offers add column if not exists expires_at timestamptz;
alter table public.offers add column if not exists category_name text not null default '';
alter table public.banners add column if not exists description text not null default '';
alter table public.banners add column if not exists discount_percent integer not null default 0 check (discount_percent between 0 and 100);
alter table public.banners add column if not exists category_name text not null default '';
alter table public.banners add column if not exists emoji text not null default '🛍️';
alter table public.banners add column if not exists image_url text;
alter table public.banners add column if not exists old_price numeric(12,2);
alter table public.banners add column if not exists new_price numeric(12,2);
update public.stores set approval_status = 'approved' where approval_status is null;
alter table public.stores alter column approval_status set default 'pending_review';
alter table public.stores alter column approval_status set not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_approval_status_check') then
    alter table public.stores add constraint stores_approval_status_check
      check (approval_status in ('pending_review','approved','rejected'));
  end if;
end $$;

alter table public.stores drop constraint if exists stores_approval_status_check;
alter table public.stores add constraint stores_approval_status_check check (approval_status in ('pending_review','approved','rejected','suspended'));

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and p.is_active = true); $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Called after Supabase Auth has verified the signup email OTP.
create or replace function public.submit_store_application(
  p_name text, p_category_name text, p_address_text text, p_description text,
  p_phone text, p_latitude double precision default null, p_longitude double precision default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_store_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  insert into public.profiles(id, role, name, email, phone_or_username, is_active)
    select v_user_id, 'merchant', coalesce(nullif(auth.jwt()->'user_metadata'->>'full_name',''), nullif(p_name,'')), auth.jwt()->>'email', p_phone, true
    on conflict (id) do update set email = excluded.email, name = excluded.name, phone_or_username = excluded.phone_or_username
    where public.profiles.role = 'merchant';
  if not exists (select 1 from public.profiles where id=v_user_id and role='merchant') then raise exception 'Merchant profile required'; end if;
  insert into public.stores(merchant_id,name,category_name,address_text,description,phone_or_whatsapp,latitude,longitude,is_open,approval_status)
    values(v_user_id,p_name,p_category_name,p_address_text,p_description,p_phone,p_latitude,p_longitude,false,'pending_review') returning id into v_store_id;
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,text,double precision,double precision) from public;
grant execute on function public.submit_store_application(text,text,text,text,text,double precision,double precision) to authenticated;

create or replace function public.admin_review_store(p_store_id uuid, p_decision text)
returns void language plpgsql security definer set search_path = ''
as $$ begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  if p_decision not in ('approved','rejected','suspended') then raise exception 'Invalid decision'; end if;
  update public.stores set approval_status=p_decision, is_active=(p_decision='approved'), approved_at=case when p_decision='approved' then coalesce(approved_at,now()) else null end where id=p_store_id and (approval_status='pending_review' or p_decision='suspended' or (approval_status='suspended' and p_decision='approved'));
  if not found then raise exception 'Store cannot be reviewed'; end if;
end $$;
revoke all on function public.admin_review_store(uuid,text) from public;
grant execute on function public.admin_review_store(uuid,text) to authenticated;

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.offers enable row level security;
alter table public.banners enable row level security;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists "Admins can view profiles" on public.profiles;
create policy "Users can view own profile" on public.profiles for select to authenticated using (id=(select auth.uid()));
create policy "Admins can view profiles" on public.profiles for select to authenticated using ((select public.is_admin()));
drop policy if exists "Public can view stores" on public.stores;
drop policy if exists "Public can view approved stores" on public.stores;
drop policy if exists "Merchant or admin can view stores" on public.stores;
drop policy if exists "Merchant can update own store settings" on public.stores;
drop policy if exists "Admin can review stores" on public.stores;
drop policy if exists "Admin can delete stores" on public.stores;
create policy "Public can view approved stores" on public.stores for select to anon, authenticated using (approval_status='approved' and is_active=true);
create policy "Merchant or admin can view stores" on public.stores for select to authenticated using (merchant_id=(select auth.uid()) or (select public.is_admin()));
create policy "Merchant can update own store settings" on public.stores for update to authenticated
  using (merchant_id=(select auth.uid()) or (select public.is_admin()))
  with check (merchant_id=(select auth.uid()) or (select public.is_admin()));
create policy "Admin can review stores" on public.stores for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Admin can delete stores" on public.stores for delete to authenticated using ((select public.is_admin()));

drop policy if exists "Public can view active offers" on public.offers;
drop policy if exists "Public can view approved active offers" on public.offers;
drop policy if exists "Merchant or admin can view offers" on public.offers;
drop policy if exists "Merchant can add offers to own store" on public.offers;
drop policy if exists "Merchant can update offers for own store" on public.offers;
drop policy if exists "Merchant can delete offers for own store" on public.offers;
drop policy if exists "Admin can manage offers" on public.offers;
create policy "Public can view approved active offers" on public.offers for select to anon, authenticated
  using (is_active=true and quantity_available>0 and (expires_at is null or expires_at>now())
    and exists(select 1 from public.stores s where s.id=store_id and s.approval_status='approved' and s.is_active=true));
create policy "Merchant or admin can view offers" on public.offers for select to authenticated
  using ((select public.is_admin()) or exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())));
create policy "Merchant can add offers to own store" on public.offers for insert to authenticated
  with check (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())));
create policy "Merchant can update offers for own store" on public.offers for update to authenticated
  using (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())) or (select public.is_admin()))
  with check (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())) or (select public.is_admin()));
create policy "Merchant can delete offers for own store" on public.offers for delete to authenticated
  using (exists(select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())) or (select public.is_admin()));

drop policy if exists "Public can view active banners" on public.banners;
drop policy if exists "Admin can manage banners" on public.banners;
create policy "Public can view active banners" on public.banners for select to anon, authenticated using (is_active=true);
create policy "Admin can manage banners" on public.banners for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Clients cannot create profiles, elevate roles, or decide review status directly.
revoke insert,update,delete on public.profiles from anon,authenticated;
revoke insert,delete on public.stores from anon,authenticated;
revoke update on public.stores from anon,authenticated;
grant delete on public.stores to authenticated;
grant update(name,category_name,description,address_text,latitude,longitude,is_open,working_hours,phone_or_whatsapp,logo_url,open_time,close_time) on public.stores to authenticated;
revoke insert,update,delete on public.banners from anon,authenticated;
grant insert,update,delete on public.banners to authenticated;
-- Public product/banner images are uploaded only by the owning merchant or an admin.
insert into storage.buckets(id,name,public) values('offer-images','offer-images',true)
  on conflict (id) do update set public=true;
drop policy if exists "Public can view offer images" on storage.objects;
drop policy if exists "Merchants and admins can upload offer images" on storage.objects;
create policy "Public can view offer images" on storage.objects for select to anon,authenticated using (bucket_id='offer-images');
create policy "Merchants and admins can upload offer images" on storage.objects for insert to authenticated
  with check (bucket_id='offer-images' and ((select public.is_admin()) or exists(select 1 from public.stores s where s.id::text=(storage.foldername(name))[1] and s.merchant_id=(select auth.uid()))));
grant select on public.profiles to authenticated;
grant select on public.stores to anon,authenticated;
grant select,insert,update,delete on public.offers to authenticated;
grant select on public.offers to anon;

-- Provision admin profiles only through SQL Editor or a trusted server:
-- UPDATE public.profiles SET role='admin' WHERE email='admin@example.com';
-- Never expose the service-role key in the browser app.

