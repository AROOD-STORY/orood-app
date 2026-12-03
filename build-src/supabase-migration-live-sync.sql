-- Run once in the Supabase SQL Editor after the current schema/migrations.
-- Unifies customer/admin/merchant announcements in public.notifications.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('all','customer','merchant')),
  store_id uuid references public.stores(id) on delete cascade,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
alter table public.notifications enable row level security;
grant select on public.notifications to anon, authenticated;
grant insert on public.notifications to authenticated;
drop policy if exists "Read live notifications" on public.notifications;
create policy "Read live notifications" on public.notifications
  for select to anon, authenticated using (
    audience in ('all','customer')
    or (select public.is_admin())
    or (audience='merchant' and exists (
      select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())
    ))
  );
drop policy if exists "Admins and store owners send notifications" on public.notifications;
create policy "Admins and store owners send notifications" on public.notifications
  for insert to authenticated with check (
    (select public.is_admin())
    or (audience in ('all','merchant') and exists (
      select 1 from public.stores s where s.id=store_id and s.merchant_id=(select auth.uid())
    ))
  );

do $$ begin
  if to_regclass('public.app_notifications') is not null then
    execute 'insert into public.notifications(id,audience,store_id,title,message,created_at,created_by) select id,audience,store_id,title,message,created_at,created_by from public.app_notifications on conflict (id) do nothing';
  end if;
end $$;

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
    insert into public.notifications(audience,store_id,title,message)
    values('merchant',p_store_id,
      case when p_decision='approved' then 'تم تفعيل متجرك' else 'تحديث طلب المتجر' end,
      case when p_decision='approved' then 'تمت الموافقة على متجرك ويمكنك الآن نشر عروضك.' else 'لم تتم الموافقة على طلب المتجر. تواصل مع الدعم لمعرفة التفاصيل.' end);
  end if;
end $$;
revoke all on function public.admin_review_store(uuid,text) from public;
grant execute on function public.admin_review_store(uuid,text) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
