-- Run after supabase-migration-otp-approval.sql to enable store cover images.
alter table public.stores add column if not exists cover_image text;
grant update (cover_image) on public.stores to authenticated;

-- RPC overload that also accepts an optional store cover image.
alter table public.stores add column if not exists owner_name text not null default '';
alter table public.stores add column if not exists owner_email text not null default '';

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
