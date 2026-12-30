-- OROOD repair v3: additive, repeatable fixes for text IDs and current RPC contracts.
-- Preserves all rows, keeps RLS enabled, and does not create duplicate tables.
create extension if not exists pgcrypto;

-- Existing production tables use text IDs without defaults. New admin inserts must still get IDs.
do $$
declare
  item record;
  prefix text;
  v_table text;
  column_type text;
begin
  foreach v_table in array array['stores','offers','banners','notifications'] loop
    if to_regclass('public.'||v_table) is not null then
      select c.data_type into column_type
      from information_schema.columns c
      where c.table_schema='public' and c.table_name=v_table and c.column_name='id';
      if column_type='text' then
        prefix := case v_table when 'stores' then 'store_' when 'offers' then 'offer_' when 'banners' then 'banner_' else 'notification_' end;
        execute format('alter table public.%I alter column id set default %L || replace(gen_random_uuid()::text,''-'','''')',v_table,prefix);
      end if;
    end if;
  end loop;
end $$;

-- Keep the admin identity check server-side and tolerant of Supabase token formats.
create or replace function public.is_orood_admin()
returns boolean language sql stable security definer set search_path=public,auth as $$
  select auth.uid() is not null
    and lower(coalesce(auth.jwt()->>'email',''))='mhtdwn70@gmail.com'
    and (lower(coalesce(auth.jwt()->>'email_verified',''))='true'
      or nullif(auth.jwt()->>'email_confirmed_at','') is not null
      or exists(select 1 from auth.users u where u.id=auth.uid() and coalesce(u.email_confirmed_at,u.confirmed_at) is not null));
$$;
revoke all on function public.is_orood_admin() from public;
grant execute on function public.is_orood_admin() to authenticated;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public,auth as $$
  select public.is_orood_admin();
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Exact named-argument contract used by build-src/supabase.js.
create or replace function public.submit_store_application(
  p_address_text text, p_category_name text, p_cover_image text default null,
  p_description text default null, p_latitude double precision default null,
  p_longitude double precision default null, p_name text default null,
  p_owner_name text default null, p_phone text default null)
returns text language plpgsql security definer set search_path=public,auth as $$
declare v_user_id uuid := auth.uid(); v_store_id text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if nullif(trim(p_name),'') is null or nullif(trim(p_owner_name),'') is null
     or nullif(trim(p_category_name),'') is null or nullif(trim(p_address_text),'') is null
     or nullif(trim(p_phone),'') is null then raise exception 'Required store application fields are missing'; end if;
  if exists(select 1 from public.stores where merchant_id=v_user_id) then
    raise exception 'This account already has a store application';
  end if;
  v_store_id := 'store_' || replace(gen_random_uuid()::text,'-','');
  insert into public.stores(id,merchant_id,owner_name,owner_email,name,category_name,category,address_text,city,district,description,phone_or_whatsapp,phone,latitude,longitude,is_open,approval_status,is_active,cover_image,open_time,close_time,created_at)
  values(v_store_id,v_user_id,p_owner_name,coalesce(auth.jwt()->>'email',''),p_name,p_category_name,p_category_name,p_address_text,coalesce(nullif(split_part(p_address_text,' · ',1),''),p_address_text),nullif(split_part(p_address_text,' · ',2),''),coalesce(p_description,''),p_phone,p_phone,p_latitude,p_longitude,false,'pending_review',true,p_cover_image,'00:00','23:59',now());
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,double precision,double precision,text,text,text) to authenticated;

-- Ensure the tables remain in the Realtime publication where present.
do $$ declare v_table text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach v_table in array array['stores','offers','banners','notifications'] loop
      if to_regclass('public.'||v_table) is not null
         and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=v_table) then
        execute format('alter publication supabase_realtime add table public.%I',v_table);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
