-- Run once in the Supabase SQL Editor; safe to run again.
alter table public.offers
  add column if not exists discount_percent integer not null default 0;

update public.offers
set discount_percent = greatest(0, least(100, round((1 - new_price / nullif(old_price, 0)) * 100)::integer))
where old_price > 0;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'offers_discount_percent_check'
      and conrelid = 'public.offers'::regclass
  ) then
    alter table public.offers add constraint offers_discount_percent_check
      check (discount_percent between 0 and 100);
  end if;
end $$;
