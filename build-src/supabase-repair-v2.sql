-- OROOD repair v2: explicit IDs, merchant update RPC, and scoped Storage policies.
create or replace function public.update_merchant_store(p_store_id text,p_name text default null,p_category_name text default null,p_address_text text default null,p_phone text default null,p_description text default null,p_is_open boolean default null,p_open_time time default null,p_close_time time default null,p_cover_image text default null)
returns public.stores language plpgsql security definer set search_path=public,auth as $$
declare result public.stores;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 update public.stores set name=coalesce(p_name,name),category_name=coalesce(p_category_name,category_name),address_text=coalesce(p_address_text,address_text),phone_or_whatsapp=coalesce(p_phone,phone_or_whatsapp),description=coalesce(p_description,description),is_open=coalesce(p_is_open,is_open),open_time=coalesce(p_open_time,open_time),close_time=coalesce(p_close_time,close_time),cover_image=coalesce(p_cover_image,cover_image) where id=p_store_id and merchant_id=auth.uid() and approval_status in ('approved','pending_review') returning * into result;
 if not found then raise exception 'Store not found or not approved'; end if; return result;
end $$;
revoke all on function public.update_merchant_store(text,text,text,text,text,text,boolean,time,time,text) from public;
grant execute on function public.update_merchant_store(text,text,text,text,text,text,boolean,time,time,text) to authenticated;

do $$ begin
 execute 'drop policy if exists "Store owners upload orood media" on storage.objects';
 execute 'drop policy if exists "Store owners update orood media" on storage.objects';
 execute 'drop policy if exists "Store owners delete orood media" on storage.objects';
 execute 'create policy "Store owners upload orood media" on storage.objects for insert to authenticated with check (bucket_id=''orood-media'' and (public.is_admin() or exists(select 1 from public.stores s where s.id=(storage.foldername(name))[2] and s.merchant_id=auth.uid())))';
 execute 'create policy "Store owners update orood media" on storage.objects for update to authenticated using (bucket_id=''orood-media'' and (public.is_admin() or exists(select 1 from public.stores s where s.id=(storage.foldername(name))[2] and s.merchant_id=auth.uid()))) with check (bucket_id=''orood-media'' and (public.is_admin() or exists(select 1 from public.stores s where s.id=(storage.foldername(name))[2] and s.merchant_id=auth.uid())))';
 execute 'create policy "Store owners delete orood media" on storage.objects for delete to authenticated using (bucket_id=''orood-media'' and (public.is_admin() or exists(select 1 from public.stores s where s.id=(storage.foldername(name))[2] and s.merchant_id=auth.uid())))';
end $$;
notify pgrst,'reload schema';
