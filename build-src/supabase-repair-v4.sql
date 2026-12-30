-- Repair v4
create or replace function public.notify_new_offer() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_store_name text;
begin
  select name into v_store_name from public.stores where id = new.store_id;
  insert into public.notifications (id,title,body,target_type,target_store_ids,created_at,audience,store_id,created_by)
  values ('notification_offer_' || replace(gen_random_uuid()::text,'-',''),
    '🔥 عرض جديد من ' || coalesce(v_store_name,'متجر موثق'),
    'تم إضافة عرض: ' || coalesce(new.title,'عرض جديد') || ' بسعر ' || coalesce(new.new_price::text,'') || ' ريال',
    'all',null,now(),'all',new.store_id,null);
  return new;
end;
$$;

drop policy if exists orood_merchant_notifications on public.notifications;
create policy orood_merchant_notifications on public.notifications for select to authenticated using (
  audience='all' or (audience='merchant' and store_id is null) or
  (audience='merchant' and exists(select 1 from public.stores s where s.id=notifications.store_id and s.merchant_id=auth.uid()))
);
drop policy if exists orood_authenticated_customer_notifications on public.notifications;
create policy orood_authenticated_customer_notifications on public.notifications for select to authenticated using (audience in ('all','customer'));
notify pgrst, 'reload schema';
