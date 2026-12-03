-- Run after supabase-migration-notifications.sql and the OTP/approval migration.
-- Admin authorization uses the authenticated email allowlist without creating
-- or changing a profiles row.
drop function if exists public.claim_admin_profile();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select
    exists (
      select 1 from public.profiles profile
      where profile.id = (select auth.uid())
        and profile.role = 'admin'
        and profile.is_active = true
    )
    or lower(coalesce((select auth.jwt()->>'email'), '')) = 'admin@orood.app'
    or exists (
      select 1
      from public.app_settings setting
      cross join lateral regexp_split_to_table(
        replace(replace(replace(lower(setting.setting_value), '[', ''), ']', ''), '"', ''),
        '[,;[:space:]]+'
      ) configured_email
      where setting.setting_key in ('admin_email', 'admin_emails')
        and btrim(configured_email) = lower(coalesce((select auth.jwt()->>'email'), ''))
    );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;
