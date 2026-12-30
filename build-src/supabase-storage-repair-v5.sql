-- Storage repair v5, retry using split_part to avoid policy-name ambiguity.
drop policy if exists "Store owners upload orood media" on storage.objects;
create policy "Store owners upload orood media" on storage.objects for insert to authenticated
with check (bucket_id='orood-media' and ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=split_part(storage.objects.name,'/',2) and s.merchant_id=(select auth.uid()) and split_part(storage.objects.name,'/',1)='stores' and split_part(storage.objects.name,'/',3) in ('offers','cover','banners'))));

drop policy if exists "Store owners update orood media" on storage.objects;
create policy "Store owners update orood media" on storage.objects for update to authenticated
using (bucket_id='orood-media' and ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=split_part(storage.objects.name,'/',2) and s.merchant_id=(select auth.uid()) and split_part(storage.objects.name,'/',1)='stores')))
with check (bucket_id='orood-media' and ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=split_part(storage.objects.name,'/',2) and s.merchant_id=(select auth.uid()) and split_part(storage.objects.name,'/',1)='stores' and split_part(storage.objects.name,'/',3) in ('offers','cover','banners'))));

drop policy if exists "Store owners delete orood media" on storage.objects;
create policy "Store owners delete orood media" on storage.objects for delete to authenticated
using (bucket_id='orood-media' and ((select public.is_admin()) or exists (select 1 from public.stores s where s.id::text=split_part(storage.objects.name,'/',2) and s.merchant_id=(select auth.uid()) and split_part(storage.objects.name,'/',1)='stores')));
