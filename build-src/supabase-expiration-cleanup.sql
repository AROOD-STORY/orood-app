-- Prepared only. Do not execute automatically. Offer expiration cleanup with dry-run support.
create or replace function public.cleanup_expired_offers(p_dry_run boolean default true)
returns table(offer_id uuid, image_path text, would_delete boolean)
language plpgsql security definer set search_path=public,storage as $$
declare r record;
begin
  for r in select o.id, o.image as image_path from public.offers o where o.expires_at is not null and o.expires_at <= now() and o.is_active = true loop
    offer_id := r.id; image_path := r.image_path; would_delete := p_dry_run;
    if not p_dry_run then update public.offers set is_active=false where id=r.id and expires_at <= now(); end if;
    return next;
  end loop;
end $$;
-- Schedule after review: select cron.schedule('orood-expired-offers', '*/15 * * * *', $$select public.cleanup_expired_offers(false);$$);
-- Storage removal belongs in a trusted server function using the Storage API. Never expose service credentials.
