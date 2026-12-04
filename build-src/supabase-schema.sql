-- Wafra MVP schema for Supabase (Postgres)
create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','merchant')),
  name text not null,
  phone_or_username text unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null unique,
  icon text,
  sort_order integer not null default 0
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.profiles(id) on delete set null,
  name text not null,
  category_id uuid references public.categories(id),
  logo_url text,
  cover_image text,
  address_text text not null,
  latitude double precision,
  longitude double precision,
  is_open boolean not null default false,
  working_hours text,
  rating numeric(2,1) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  title text not null,
  description text,
  image_url text,
  old_price numeric(12,2) not null check (old_price > 0),
  new_price numeric(12,2) not null check (new_price >= 0 and new_price < old_price),
  discount_percent integer not null default 0 check (discount_percent between 0 and 100),
  quantity_available integer not null default 0 check (quantity_available >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  image_url text,
  target_store_id uuid references public.stores(id) on delete set null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.stores enable row level security;
alter table public.offers enable row level security;
alter table public.banners enable row level security;

-- Public visitors can browse active offers, store profiles and active banners.
create policy "Public can view categories" on public.categories for select using (true);
create policy "Public can view stores" on public.stores for select using (true);
create policy "Public can view active offers" on public.offers for select using (is_active = true);
create policy "Public can view active banners" on public.banners for select using (is_active = true);
create policy "Users can view own profile" on public.profiles for select using (auth.uid() = id);

-- Create merchant/admin accounts through the Supabase Auth dashboard or a trusted server.
-- Never expose the service_role key in this browser application.
