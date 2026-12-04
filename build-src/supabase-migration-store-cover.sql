-- Run after supabase-migration-otp-approval.sql to enable store cover images.
alter table public.stores add column if not exists cover_image text;
grant update (cover_image) on public.stores to authenticated;

-- RPC overload that also accepts an optional store cover image.
create or replace function public.submit_store_application(
  p_name text, p_category_name text, p_address_text text, p_description text,
  p_phone text, p_latitude double precision, p_longitude double precision,
  p_cover_image text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_store_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  insert into public.profiles(id, role, name, email, phone_or_username, is_active)
    select v_user_id, 'merchant', coalesce(nullif(auth.jwt()->'user_metadata'->>'full_name',''), nullif(p_name,'')), auth.jwt()->>'email', p_phone, true
    on conflict (id) do update set email=excluded.email, name=excluded.name, phone_or_username=excluded.phone_or_username
    where public.profiles.role='merchant';
  if not exists (select 1 from public.profiles where id=v_user_id and role='merchant') then raise exception 'Merchant profile required'; end if;
  insert into public.stores(merchant_id,name,category_name,address_text,description,phone_or_whatsapp,latitude,longitude,is_open,approval_status,cover_image)
    values(v_user_id,p_name,p_category_name,p_address_text,p_description,p_phone,p_latitude,p_longitude,false,'pending_review',p_cover_image)
    returning id into v_store_id;
  return v_store_id;
end $$;
revoke all on function public.submit_store_application(text,text,text,text,text,double precision,double precision,text) from public;
grant execute on function public.submit_store_application(text,text,text,text,text,double precision,double precision,text) to authenticated;
