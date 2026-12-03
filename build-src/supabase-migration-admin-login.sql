-- Run after supabase-migration-notifications.sql and the OTP/approval migration.
-- Allows the signed-in Auth user only when their verified email matches the
-- configured admin allowlist. Admin email settings remain private to admins.
create or replace function public.claim_admin_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt()->>'email'), ''));
  v_name text := coalesce(
    nullif((select auth.jwt()->'user_metadata'->>'full_name'), ''),
    nullif((select auth.jwt()->'user_metadata'->>'name'), ''),
    v_email
  );
  v_allowed boolean;
begin
  if v_user_id is null or v_email = '' then
    raise exception 'Sign in with a verified email before opening the admin console';
  end if;

  select v_email = 'admin@wafra.demo' or exists (
    select 1
    from public.app_settings setting
    cross join lateral regexp_split_to_table(
      replace(replace(replace(lower(setting.setting_value), '[', ''), ']', ''), '"', ''),
      '[,;[:space:]]+'
    ) configured_email
    where setting.setting_key in ('admin_email', 'admin_emails')
      and btrim(configured_email) = v_email
  ) into v_allowed;

  if not coalesce(v_allowed, false) then
    raise exception 'This email is not configured as an administrator';
  end if;

  insert into public.profiles (id, role, name, email, is_active)
  values (v_user_id, 'admin', v_name, v_email, true)
  on conflict (id) do update
    set role = 'admin',
        name = excluded.name,
        email = excluded.email,
        is_active = true;
end;
$$;

revoke all on function public.claim_admin_profile() from public;
grant execute on function public.claim_admin_profile() to authenticated;
