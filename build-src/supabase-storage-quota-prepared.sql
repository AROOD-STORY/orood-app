-- Prepared only. Per-store active product image quota (default 50).
alter table public.stores add column if not exists active_product_image_limit integer not null default 50;
create or replace function public.enforce_store_image_limit() returns trigger language plpgsql security definer set search_path=public as $$
declare limit_count integer; active_count integer; begin
 select coalesce(active_product_image_limit,50) into limit_count from public.stores where id=new.store_id;
 if new.image is not null and coalesce(new.is_active,true) then
   select count(*) into active_count from public.offers where store_id=new.store_id and image is not null and is_active and id<>new.id;
   if active_count >= limit_count then raise exception 'Store image limit reached'; end if;
 end if; return new; end $$;
drop trigger if exists enforce_store_image_limit on public.offers;
create trigger enforce_store_image_limit before insert or update of image,is_active,store_id on public.offers for each row execute function public.enforce_store_image_limit();
