-- Run after supabase-migration-otp-approval.sql in Supabase SQL Editor.
-- Adds public announcements, store-targeted notices and editable support contact.
create table if not exists public.app_notifications (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('all','customer','merchant')),
  store_id uuid references public.stores(id) on delete cascade,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
alter table public.app_notifications enable row level security;
grant select on public.app_notifications to anon, authenticated;
grant insert on public.app_notifications to authenticated;
drop policy if exists "Read announcements and own store notices" on public.app_notifications;
create policy "Read announcements and own store notices" on public.app_notifications
  for select to anon, authenticated using (
    audience in ('all','customer')
    or (select public.is_admin())
    or (audience='merchant' and exists (
      select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())
    ))
  );
drop policy if exists "Admin or own merchant announcement can be sent" on public.app_notifications;
create policy "Admin or own merchant announcement can be sent" on public.app_notifications
  for insert to authenticated with check (
    (select public.is_admin())
    or (audience='all' and exists (
      select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())
    ))
  );

create table if not exists public.app_settings (
  setting_key text primary key,
  setting_value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.app_settings enable row level security;
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;
drop policy if exists "Read public app settings" on public.app_settings;
create policy "Read public app settings" on public.app_settings for select to anon,authenticated using (setting_key='support_phone' or (select public.is_admin()));
drop policy if exists "Admins manage app settings" on public.app_settings;
create policy "Admins manage app settings" on public.app_settings for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

alter table public.banners add column if not exists offer_id uuid references public.offers(id) on delete set null;
alter table public.stores add column if not exists activated_at timestamptz;
update public.stores set activated_at=approved_at where activated_at is null and approved_at is not null;

create or replace function public.admin_review_store(p_store_id uuid, p_decision text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  if p_decision not in ('approved','rejected','suspended') then raise exception 'Invalid decision'; end if;
  update public.stores set approval_status=p_decision,
    is_active=(p_decision='approved'),
    approved_at=case when p_decision='approved' then coalesce(approved_at,now()) else null end,
    activated_at=case when p_decision='approved' then coalesce(activated_at,now()) else null end
    where id=p_store_id and (approval_status='pending_review' or p_decision='suspended' or (approval_status='suspended' and p_decision='approved'))
    returning name into v_name;
  if not found then raise exception 'Store cannot be reviewed'; end if;
  if p_decision in ('approved','rejected') then
    insert into public.app_notifications(audience,store_id,title,message)
    values('merchant',p_store_id,
      case when p_decision='approved' then 'تم تفعيل متجرك' else 'تحديث طلب المتجر' end,
      case when p_decision='approved' then 'تمت الموافقة على متجرك ويمكنك الآن نشر عروضك.' else 'لم تتم الموافقة على طلب المتجر. تواصل مع الدعم لمعرفة التفاصيل.' end);
  end if;
end $$;
revoke all on function public.admin_review_store(uuid,text) from public;
grant execute on function public.admin_review_store(uuid,text) to authenticated;

-- Turn on live client updates for the unified app data tables.
do $$
declare v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['stores','offers','banners','app_notifications','app_settings'] loop
      if to_regclass('public.' || v_table) is not null
        and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=v_table) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;
