-- ============================================================================
-- LOOTARA — schema inicial
--
-- Correção de segurança em relação à tentativa anterior:
--   * has_role() NUNCA é chamada por políticas destinadas a `anon`.
--   * Toda política que usa has_role() é declarada `TO authenticated`.
--   * EXECUTE em has_role() é revogado de PUBLIC/anon e concedido somente a
--     authenticated/service_role.
--   * As políticas públicas (catálogo, lojas, banners, avaliações, posts) usam
--     apenas colunas de status/visibilidade e valem para `anon, authenticated`.
--
-- Execute este arquivo inteiro no SQL Editor do Supabase (ou via Lovable).
-- ============================================================================

begin;

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('admin', 'seller', 'affiliate', 'customer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_type as enum ('mod', 'game', 'gift_card', 'topup', 'digital', 'resource');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_status as enum ('draft', 'pending', 'active', 'suspended', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum ('pending', 'paid', 'processing', 'delivered', 'cancelled', 'refunded', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_provider as enum ('stripe', 'mercadopago', 'purincash');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'requires_action', 'succeeded', 'failed', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.delivery_status as enum ('pending', 'awaiting_seller', 'delivered', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payout_status as enum ('requested', 'processing', 'paid', 'rejected');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- updated_at helper
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  username text not null,
  display_name text,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_lower_key on public.users (lower(email));
create unique index users_username_lower_key on public.users (lower(username));

create table public.user_profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  banner_url text,
  website text,
  country text,
  social_links jsonb not null default '{}'::jsonb,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references public.users (id) on delete cascade,
  role public.app_role not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.sellers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  display_name text not null,
  legal_name text,
  tax_id text,
  payout_provider text,
  payout_details jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.seller_stores (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null unique references public.sellers (id) on delete cascade,
  name text not null,
  slug text not null unique,
  description text,
  logo_url text,
  banner_url text,
  status text not null default 'active' check (status in ('active', 'hidden', 'suspended')),
  rating numeric(3, 2) not null default 0 check (rating >= 0 and rating <= 5),
  total_sales integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.product_categories (id) on delete set null,
  name text not null,
  slug text not null unique,
  description text,
  icon text,
  kind public.product_type,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.game_platforms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  store_id uuid references public.seller_stores (id) on delete set null,
  category_id uuid references public.product_categories (id) on delete set null,
  platform_id uuid references public.game_platforms (id) on delete set null,
  type public.product_type not null,
  status public.product_status not null default 'draft',
  name text not null,
  slug text not null unique,
  short_description text,
  description text,
  thumbnail_url text,
  gallery jsonb not null default '[]'::jsonb,
  video_url text,
  price_cents integer not null default 0 check (price_cents >= 0),
  delivery_mode text not null default 'automatic'
    check (delivery_mode in ('automatic', 'semi', 'manual')),
  external_source text not null default 'internal'
    check (external_source in ('internal', 'legas', 'modrinth', 'topix')),
  external_game text,
  external_item_id text,
  external_base_price_cents integer check (external_base_price_cents is null or external_base_price_cents >= 0),
  compare_at_cents integer check (compare_at_cents is null or compare_at_cents >= 0),
  currency text not null default 'BRL' check (char_length(currency) = 3),
  is_featured boolean not null default false,
  is_bestseller boolean not null default false,
  stock_quantity integer check (stock_quantity is null or stock_quantity >= 0),
  version text,
  requirements jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  rating numeric(3, 2) not null default 0 check (rating >= 0 and rating <= 5),
  review_count integer not null default 0,
  sales_count integer not null default 0,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_status_type_idx on public.products (status, type);
create index products_seller_idx on public.products (seller_id);
create index products_category_idx on public.products (category_id);
create index products_platform_idx on public.products (platform_id);
create index products_name_search_idx on public.products using gin (to_tsvector('portuguese', coalesce(name, '') || ' ' || coalesce(short_description, '')));
create unique index products_external_item_uidx
  on public.products (external_item_id)
  where external_item_id is not null;

create table public.product_files (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name text not null,
  storage_path text not null,
  file_size bigint,
  mime_type text,
  checksum text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.product_versions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  version text not null,
  changelog text,
  file_path text,
  is_current boolean not null default false,
  released_at timestamptz not null default now()
);

create table public.product_compatibility (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  platform_id uuid references public.game_platforms (id) on delete set null,
  game_name text,
  game_version text,
  requirements jsonb not null default '{}'::jsonb,
  notes text
);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'converted', 'abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null default 1 check (quantity > 0 and quantity <= 99),
  created_at timestamptz not null default now(),
  unique (cart_id, product_id)
);

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid references public.sellers (id) on delete cascade,
  code text not null,
  type text not null check (type in ('percent', 'fixed')),
  value integer not null check (value > 0),
  min_order_cents integer not null default 0,
  max_uses integer,
  used_count integer not null default 0,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index coupons_code_lower_key on public.coupons (lower(code));

create table public.affiliate_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete cascade,
  code text not null unique,
  commission_rate_bps integer not null default 500 check (commission_rate_bps between 0 and 5000),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table public.affiliate_links (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliate_accounts (id) on delete cascade,
  product_id uuid references public.products (id) on delete cascade,
  code text not null unique,
  destination_url text not null,
  clicks integer not null default 0,
  conversions integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  buyer_id uuid not null references public.users (id) on delete restrict,
  status public.order_status not null default 'pending',
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  seller_amount_cents integer not null default 0 check (seller_amount_cents >= 0),
  currency text not null default 'BRL' check (char_length(currency) = 3),
  coupon_id uuid references public.coupons (id) on delete set null,
  affiliate_user_id uuid references public.users (id) on delete set null,
  checkout_url text,
  metadata jsonb not null default '{}'::jsonb,
  paid_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index orders_status_idx on public.orders (status);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  seller_id uuid not null references public.sellers (id) on delete restrict,
  product_name text not null,
  product_type public.product_type not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity integer not null check (quantity > 0),
  total_cents integer not null check (total_cents >= 0),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  seller_amount_cents integer not null default 0 check (seller_amount_cents >= 0),
  delivery_status public.delivery_status not null default 'pending',
  delivery_mode text not null default 'automatic'
    check (delivery_mode in ('automatic', 'semi', 'manual')),
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_seller_idx on public.order_items (seller_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider public.payment_provider not null,
  provider_payment_id text unique,
  status public.payment_status not null default 'pending',
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'BRL',
  method text,
  client_secret text,
  raw_event jsonb,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_order_idx on public.payments (order_id);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references public.payments (id) on delete cascade,
  provider public.payment_provider not null,
  event_id text not null unique,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.digital_keys (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  key_value text not null,
  is_used boolean not null default false,
  assigned_order_item_id uuid references public.order_items (id) on delete set null,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index digital_keys_product_unused_idx on public.digital_keys (product_id, is_used);

create table public.topups (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null unique references public.order_items (id) on delete cascade,
  player_id text not null,
  server text,
  region text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'delivered', 'failed')),
  provider_ref text,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  order_item_id uuid references public.order_items (id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  title text,
  comment text,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, user_id)
);

create table public.favorites (
  user_id uuid not null references public.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table public.downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  product_file_id uuid references public.product_files (id) on delete set null,
  file_name text not null,
  storage_path text not null,
  download_token text not null unique,
  expires_at timestamptz,
  downloaded_at timestamptz,
  created_at timestamptz not null default now()
);
create index downloads_user_idx on public.downloads (user_id, created_at desc);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  type text not null check (type in ('purchase', 'sale', 'commission', 'affiliate', 'payout', 'payout_fee', 'refund', 'topup')),
  amount_cents integer not null,
  status text not null default 'completed' check (status in ('pending', 'completed', 'failed', 'reversed')),
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.commission_records (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  seller_id uuid not null references public.sellers (id) on delete restrict,
  gross_cents integer not null check (gross_cents >= 0),
  rate_basis_points integer not null default 500 check (rate_basis_points between 0 and 5000),
  commission_cents integer not null check (commission_cents >= 0),
  seller_net_cents integer not null check (seller_net_cents >= 0),
  created_at timestamptz not null default now()
);
create index commission_records_seller_idx on public.commission_records (seller_id, created_at desc);
create unique index commission_records_order_item_uidx
  on public.commission_records (order_item_id);

create table public.seller_balances (
  seller_id uuid primary key references public.sellers (id) on delete cascade,
  available_cents integer not null default 0 check (available_cents >= 0),
  pending_cents integer not null default 0 check (pending_cents >= 0),
  total_withdrawn_cents integer not null default 0 check (total_withdrawn_cents >= 0),
  updated_at timestamptz not null default now()
);

create table public.seller_payouts (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  fee_bps integer not null default 299 check (fee_bps between 0 and 5000),
  fee_cents integer not null default 0 check (fee_cents >= 0),
  net_cents integer not null default 0 check (net_cents >= 0),
  check (fee_cents + net_cents = amount_cents),
  status public.payout_status not null default 'requested',
  method text,
  payout_details jsonb not null default '{}'::jsonb,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index seller_payouts_seller_idx on public.seller_payouts (seller_id, created_at desc);

-- Platform fee withdrawals (owner-only panel). Amounts here are the
-- accumulated platform revenue: delivered-sale commissions + Pix payout fees.
create table public.platform_fee_withdrawals (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.users (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  pix_key text not null,
  status public.payout_status not null default 'requested',
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index platform_fee_withdrawals_created_idx
  on public.platform_fee_withdrawals (created_at desc);

create table public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliate_accounts (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'reversed')),
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null default 'system',
  title text not null,
  message text,
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, is_read, created_at desc);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  title text not null,
  body text,
  image_url text,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden')),
  likes_count integer not null default 0,
  comments_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete cascade,
  body text not null,
  is_visible boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users (id) on delete cascade,
  target_type text not null check (target_type in ('product', 'store', 'user', 'post', 'comment', 'review')),
  target_id uuid not null,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  image_url text,
  cta_label text,
  cta_url text,
  placement text not null default 'home_hero',
  is_active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'user_profiles', 'sellers', 'seller_stores', 'products', 'carts',
    'orders', 'payments', 'reviews', 'seller_payouts', 'posts', 'settings'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Role helper
--   SECURITY DEFINER + empty search_path.
--   Execute is revoked from anon/PUBLIC below. Policies that call it are
--   restricted to authenticated, so anonymous requests never evaluate it.
-- ----------------------------------------------------------------------------
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = _user_id
      and role = _role
  );
$$;

revoke all on function public.has_role(uuid, public.app_role) from public;
revoke all on function public.has_role(uuid, public.app_role) from anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.has_role(uuid, public.app_role) to service_role;

create or replace function public.current_seller_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.sellers where user_id = auth.uid() limit 1;
$$;
revoke all on function public.current_seller_id() from public;
revoke all on function public.current_seller_id() from anon;
grant execute on function public.current_seller_id() to authenticated;
grant execute on function public.current_seller_id() to service_role;

-- ----------------------------------------------------------------------------
-- Order ownership helpers
--   Policies on orders/order_items/payments/digital_keys/topups would recurse
--   if they joined each other directly: orders -> order_items -> orders.
--   These SECURITY DEFINER helpers break the cycle (they read with the owner's
--   rights, where RLS is not applied).
-- ----------------------------------------------------------------------------
create or replace function public.is_order_buyer(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id and o.buyer_id = auth.uid()
  );
$$;
revoke all on function public.is_order_buyer(uuid) from public;
revoke all on function public.is_order_buyer(uuid) from anon;
grant execute on function public.is_order_buyer(uuid) to authenticated;
grant execute on function public.is_order_buyer(uuid) to service_role;

create or replace function public.is_order_seller(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.order_items oi
    where oi.order_id = p_order_id and oi.seller_id = public.current_seller_id()
  );
$$;
revoke all on function public.is_order_seller(uuid) from public;
revoke all on function public.is_order_seller(uuid) from anon;
grant execute on function public.is_order_seller(uuid) to authenticated;
grant execute on function public.is_order_seller(uuid) to service_role;

create or replace function public.is_order_item_buyer(p_order_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.id = p_order_item_id and o.buyer_id = auth.uid()
  );
$$;
revoke all on function public.is_order_item_buyer(uuid) from public;
revoke all on function public.is_order_item_buyer(uuid) from anon;
grant execute on function public.is_order_item_buyer(uuid) to authenticated;
grant execute on function public.is_order_item_buyer(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- New auth user -> public.users / user_profiles / customer role
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
begin
  v_username := nullif(trim(both from coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if v_username is null then
    v_username := split_part(coalesce(new.email, 'player'), '@', 1);
  end if;
  v_username := v_username || '_' || substr(new.id::text, 1, 6);

  insert into public.users (id, email, username, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@phone.local'),
    v_username,
    coalesce(nullif(trim(both from coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''), split_part(coalesce(new.email, 'player'), '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  insert into public.user_profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'customer')
  on conflict (user_id, role) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Backfill accounts that signed up before this migration ran.
do $$
declare
  u record;
  v_username text;
begin
  for u in select * from auth.users loop
    v_username := nullif(trim(both from coalesce(u.raw_user_meta_data ->> 'username', '')), '');
    if v_username is null then
      v_username := split_part(coalesce(u.email, 'player'), '@', 1);
    end if;
    v_username := v_username || '_' || substr(u.id::text, 1, 6);

    insert into public.users (id, email, username, display_name, avatar_url)
    values (
      u.id,
      coalesce(u.email, u.id::text || '@phone.local'),
      v_username,
      coalesce(nullif(trim(both from coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''), split_part(coalesce(u.email, 'player'), '@', 1)),
      u.raw_user_meta_data ->> 'avatar_url'
    )
    on conflict (id) do nothing;

    insert into public.user_profiles (user_id)
    values (u.id)
    on conflict (user_id) do nothing;

    insert into public.user_roles (user_id, role)
    values (u.id, 'customer')
    on conflict (user_id, role) do nothing;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Create order (server-side pricing; the client never sends prices)
-- ----------------------------------------------------------------------------
create or replace function public.create_order(p_items jsonb, p_metadata jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_order_id uuid := gen_random_uuid();
  v_order_number text;
  v_subtotal integer := 0;
  v_fee_total integer := 0;
  v_seller_total integer := 0;
  v_item record;
  v_product record;
  v_qty integer;
  v_line integer;
  v_fee integer;
  v_net integer;
  v_order_item_id uuid;
  v_key_count integer;
  v_commission_bps integer;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_cart';
  end if;

  select coalesce(nullif(value #>> '{}', '')::integer, 500) into v_commission_bps
  from public.settings
  where key = 'platform_commission_bps';

  v_commission_bps := greatest(0, least(coalesce(v_commission_bps, 500), 5000));

  for v_item in
    select *
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  loop
    v_qty := greatest(1, least(coalesce(v_item.quantity, 1), 99));
    select * into v_product
    from public.products p
    where p.id = v_item.product_id
      and p.status = 'active';

    if not found then
      raise exception 'product_unavailable:%', v_item.product_id;
    end if;

    if not exists (
      select 1 from public.sellers s
      where s.id = v_product.seller_id and s.status = 'active'
    ) then
      raise exception 'seller_unavailable:%', v_product.name;
    end if;

    if v_product.stock_quantity is not null and v_product.stock_quantity < v_qty then
      raise exception 'insufficient_stock:%', v_product.name;
    end if;

    -- Automatic key products must have enough unused keys at checkout time.
    -- Manual/semi products may receive keys later from the seller.
    if coalesce(v_product.delivery_mode, 'automatic') = 'automatic'
       and exists (select 1 from public.digital_keys k where k.product_id = v_product.id) then
      select count(*) into v_key_count
      from public.digital_keys k
      where k.product_id = v_product.id and k.is_used = false;
      if v_key_count < v_qty then
        raise exception 'insufficient_stock:%', v_product.name;
      end if;
    end if;

    v_line := v_product.price_cents * v_qty;
    v_fee := round(v_line * v_commission_bps / 10000.0)::integer;
    v_subtotal := v_subtotal + v_line;
    v_fee_total := v_fee_total + v_fee;
    v_seller_total := v_seller_total + (v_line - v_fee);
  end loop;

  v_order_number := 'LTR-' || to_char(now(), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.orders (
    id, order_number, buyer_id, status, subtotal_cents, total_cents,
    platform_fee_cents, seller_amount_cents, currency, metadata
  )
  values (
    v_order_id, v_order_number, v_user, 'pending', v_subtotal, v_subtotal,
    v_fee_total, v_seller_total, 'BRL', coalesce(p_metadata, '{}'::jsonb)
  );

  for v_item in
    select *
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  loop
    v_qty := greatest(1, least(coalesce(v_item.quantity, 1), 99));
    select * into v_product from public.products p where p.id = v_item.product_id;
    v_line := v_product.price_cents * v_qty;
    v_fee := round(v_line * v_commission_bps / 10000.0)::integer;
    v_net := v_line - v_fee;

    insert into public.order_items (
      order_id, product_id, seller_id, product_name, product_type,
      unit_price_cents, quantity, total_cents, platform_fee_cents, seller_amount_cents,
      delivery_mode
    )
    values (
      v_order_id, v_product.id, v_product.seller_id, v_product.name, v_product.type,
      v_product.price_cents, v_qty, v_line, v_fee, v_net,
      coalesce(v_product.delivery_mode, 'automatic')
    )
    returning id into v_order_item_id;

    -- A comissão NÃO é lançada aqui: o pedido ainda está pendente e o
    -- pagamento pode nunca ser aprovado. Ela só é registrada depois da
    -- aprovação do pagamento, via public.record_order_commissions().
  end loop;

  delete from public.carts where user_id = v_user;

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, jsonb) from public;
revoke all on function public.create_order(jsonb, jsonb) from anon;
grant execute on function public.create_order(jsonb, jsonb) to authenticated;
grant execute on function public.create_order(jsonb, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- Record the platform commission for an order ONLY after payment approval.
-- Idempotent per order item: safe to call again on Stripe webhook retries.
-- ----------------------------------------------------------------------------
create or replace function public.record_order_commissions(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_bps integer;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status in ('refunded', 'cancelled') then
    return;
  end if;
  if v_order.paid_at is null and v_order.status not in ('paid', 'processing', 'delivered') then
    raise exception 'order_not_paid';
  end if;

  select coalesce(nullif(value #>> '{}', '')::integer, 500) into v_bps
  from public.settings
  where key = 'platform_commission_bps';
  v_bps := greatest(0, least(coalesce(v_bps, 500), 5000));

  insert into public.commission_records (
    order_id, order_item_id, seller_id, gross_cents,
    rate_basis_points, commission_cents, seller_net_cents
  )
  select o.id, oi.id, oi.seller_id, oi.total_cents,
         v_bps, oi.platform_fee_cents, oi.seller_amount_cents
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.id = p_order_id
  on conflict (order_item_id) do nothing;
end;
$$;

revoke all on function public.record_order_commissions(uuid) from public;
revoke all on function public.record_order_commissions(uuid) from anon;
revoke all on function public.record_order_commissions(uuid) from authenticated;
grant execute on function public.record_order_commissions(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Deliver one order item (internal; called by fulfill_order / seller_confirm_delivery)
--   Assigns keys, grants downloads, updates counters/balances/transactions.
--   Saldo do vendedor só é creditado aqui, na entrega efetiva do item.
-- ----------------------------------------------------------------------------
create or replace function public.deliver_order_item(p_order_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item record;
  v_file record;
  v_key record;
  v_key_count integer;
  v_affiliate record;
  v_aff_amount integer;
begin
  select * into v_item
  from public.order_items
  where id = p_order_item_id
  for update;

  if not found then
    raise exception 'order_item_not_found';
  end if;

  if v_item.delivery_status = 'delivered' then
    return;
  end if;

  select * into v_order
  from public.orders
  where id = v_item.order_id
  for update;

  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status in ('refunded', 'cancelled') then
    raise exception 'order_not_fulfillable';
  end if;

  -- Never mark an item delivered without the keys the buyer paid for.
  if exists (select 1 from public.digital_keys k where k.product_id = v_item.product_id) then
    select count(*) into v_key_count
    from public.digital_keys k
    where k.product_id = v_item.product_id and k.is_used = false;
    if v_key_count < v_item.quantity then
      raise exception 'insufficient_keys:%', v_item.product_name;
    end if;
  end if;

  -- Assign one unused key per unit when the product has keys.
  for v_key in
    select * from public.digital_keys
    where product_id = v_item.product_id and is_used = false
    order by created_at
    limit v_item.quantity
    for update skip locked
  loop
    update public.digital_keys
    set is_used = true, assigned_order_item_id = v_item.id, delivered_at = now()
    where id = v_key.id;
  end loop;

  -- Grant downloads for all files of the product.
  for v_file in
    select * from public.product_files where product_id = v_item.product_id
  loop
    insert into public.downloads (
      user_id, product_id, order_item_id, product_file_id,
      file_name, storage_path, download_token, expires_at
    )
    values (
      v_order.buyer_id, v_item.product_id, v_item.id, v_file.id,
      v_file.name, v_file.storage_path,
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      now() + interval '365 days'
    )
    on conflict (download_token) do nothing;
  end loop;

  if v_item.product_type = 'topup' then
    insert into public.topups (order_item_id, player_id, server, region, status)
    select v_item.id,
      coalesce(v_order.metadata ->> 'player_id', ''),
      v_order.metadata ->> 'server',
      v_order.metadata ->> 'region',
      'pending'
    on conflict (order_item_id) do nothing;
  end if;

  update public.order_items
  set delivery_status = 'delivered', delivered_at = now()
  where id = v_item.id;

  update public.products
  set sales_count = sales_count + v_item.quantity,
      stock_quantity = case
        when stock_quantity is null then null
        else greatest(0, stock_quantity - v_item.quantity)
      end
  where id = v_item.product_id;

  update public.seller_stores
  set total_sales = total_sales + v_item.quantity
  where seller_id = v_item.seller_id;

  update public.seller_balances
  set available_cents = available_cents + v_item.seller_amount_cents,
      updated_at = now()
  where seller_id = v_item.seller_id;

  if not found then
    insert into public.seller_balances (seller_id, available_cents)
    values (v_item.seller_id, v_item.seller_amount_cents);
  end if;

  insert into public.transactions (user_id, order_id, type, amount_cents, description)
  select v_order.buyer_id, v_order.id, 'purchase', -v_item.total_cents, v_item.product_name;

  insert into public.transactions (user_id, order_id, type, amount_cents, description)
  select s.user_id, v_order.id, 'sale', v_item.seller_amount_cents, v_item.product_name
  from public.sellers s
  where s.id = v_item.seller_id;

  insert into public.transactions (user_id, order_id, type, amount_cents, description)
  select u.id, v_order.id, 'commission', v_item.platform_fee_cents, 'Comissão LOOTARA'
  from public.user_roles ur
  join public.users u on u.id = ur.user_id
  where ur.role = 'admin'
  limit 1;

  if v_order.affiliate_user_id is not null then
    select * into v_affiliate
    from public.affiliate_accounts
    where user_id = v_order.affiliate_user_id and status = 'active'
    limit 1;

    if found then
      v_aff_amount := round(v_item.total_cents * (v_affiliate.commission_rate_bps / 10000.0))::integer;
      insert into public.affiliate_commissions (affiliate_id, order_id, order_item_id, amount_cents)
      values (v_affiliate.id, v_order.id, v_item.id, v_aff_amount);
    end if;
  end if;
end;
$$;

revoke all on function public.deliver_order_item(uuid) from public;
revoke all on function public.deliver_order_item(uuid) from anon;
revoke all on function public.deliver_order_item(uuid) from authenticated;
grant execute on function public.deliver_order_item(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Fulfill a paid order (called by the Stripe webhook with service_role only)
--   automatic items are delivered immediately; manual/semi items wait for the
--   seller to confirm in the seller panel (seller_confirm_delivery).
-- ----------------------------------------------------------------------------
create or replace function public.fulfill_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status in ('refunded', 'cancelled') then
    raise exception 'order_not_fulfillable';
  end if;

  update public.orders
  set status = 'processing', paid_at = coalesce(paid_at, now())
  where id = p_order_id;

  for v_item in
    select * from public.order_items
    where order_id = p_order_id and delivery_status = 'pending'
    order by created_at
  loop
    if v_item.product_type <> 'topup'
       and coalesce(v_item.delivery_mode, 'automatic') in ('manual', 'semi') then
      update public.order_items
      set delivery_status = 'awaiting_seller'
      where id = v_item.id;

      insert into public.notifications (user_id, type, title, message, link)
      select s.user_id, 'order', 'Venda aguardando entrega',
        'Sua venda de ' || v_item.product_name || ' foi paga e aguarda sua confirmação de entrega.',
        '/seller'
      from public.sellers s
      where s.id = v_item.seller_id;
    else
      perform public.deliver_order_item(v_item.id);
    end if;
  end loop;

  if exists (
    select 1 from public.order_items
    where order_id = p_order_id
      and delivery_status in ('pending', 'awaiting_seller')
  ) then
    -- Paid, but at least one item still waits for the seller. The buyer sees
    -- the file/keys only after seller_confirm_delivery.
    return;
  end if;

  update public.orders
  set status = 'delivered', delivered_at = now()
  where id = p_order_id;

  insert into public.notifications (user_id, type, title, message, link)
  values (
    v_order.buyer_id,
    'order',
    'Pedido entregue',
    'Seu pedido ' || v_order.order_number || ' foi pago e entregue.',
    '/dashboard/orders'
  );
end;
$$;

revoke all on function public.fulfill_order(uuid) from public;
revoke all on function public.fulfill_order(uuid) from anon;
revoke all on function public.fulfill_order(uuid) from authenticated;
grant execute on function public.fulfill_order(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Seller confirms delivery for manual/semi items (semi = one-click confirm,
-- manual = seller may also paste the keys being delivered in p_keys).
-- ----------------------------------------------------------------------------
create or replace function public.seller_confirm_delivery(
  p_order_item_id uuid,
  p_keys text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid := public.current_seller_id();
  v_item record;
  v_order record;
begin
  if v_seller is null then
    raise exception 'not_authorized';
  end if;

  select oi.*, o.status as order_status, o.buyer_id, o.order_number
  into v_item
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.id = p_order_item_id
  for update of oi, o;

  if not found then
    raise exception 'order_item_not_found';
  end if;
  if v_item.seller_id <> v_seller then
    raise exception 'not_authorized';
  end if;
  if v_item.order_status in ('refunded', 'cancelled') then
    raise exception 'order_not_fulfillable';
  end if;
  if v_item.delivery_status <> 'awaiting_seller' then
    raise exception 'delivery_not_awaiting_seller';
  end if;

  if p_keys is not null and btrim(p_keys) <> '' then
    insert into public.digital_keys (product_id, key_value)
    select v_item.product_id, btrim(k)
    from regexp_split_to_table(p_keys, '[\r\n,]+') as k
    where btrim(k) <> '';
  end if;

  perform public.deliver_order_item(p_order_item_id);

  select * into v_order from public.orders where id = v_item.order_id;

  if not exists (
    select 1 from public.order_items
    where order_id = v_item.order_id
      and delivery_status in ('pending', 'awaiting_seller')
  ) then
    update public.orders
    set status = 'delivered', delivered_at = now()
    where id = v_item.order_id;

    insert into public.notifications (user_id, type, title, message, link)
    values (
      v_order.buyer_id,
      'order',
      'Pedido entregue',
      'Seu pedido ' || v_order.order_number || ' foi entregue pelo vendedor.',
      '/dashboard/orders'
    );
  end if;
end;
$$;

revoke all on function public.seller_confirm_delivery(uuid, text) from public;
revoke all on function public.seller_confirm_delivery(uuid, text) from anon;
grant execute on function public.seller_confirm_delivery(uuid, text) to authenticated;
grant execute on function public.seller_confirm_delivery(uuid, text) to service_role;


-- Buyers may self-fulfill only orders whose server-calculated total is zero.
create or replace function public.fulfill_free_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and buyer_id = auth.uid()
  for update;

  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.total_cents <> 0 then
    raise exception 'order_requires_payment';
  end if;
  if v_order.status = 'delivered' then
    return;
  end if;

  -- Free orders have no payment step; confirming them here is the approval
  -- that allows the (zero-value) commission record to be created.
  update public.orders
  set status = 'paid', paid_at = coalesce(paid_at, now())
  where id = p_order_id;

  perform public.record_order_commissions(p_order_id);
  perform public.fulfill_order(p_order_id);
end;
$$;

revoke all on function public.fulfill_free_order(uuid) from public;
revoke all on function public.fulfill_free_order(uuid) from anon;
grant execute on function public.fulfill_free_order(uuid) to authenticated;
grant execute on function public.fulfill_free_order(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Seller payout request
-- ----------------------------------------------------------------------------
create or replace function public.request_payout(p_amount_cents integer, p_method text default 'pix')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid := public.current_seller_id();
  v_balance record;
  v_payout_id uuid := gen_random_uuid();
  v_fee_bps integer := 0;
  v_setting_bps integer;
  v_min_fee integer := 0;
  v_setting_min_fee integer;
  v_fee integer := 0;
  v_net integer := 0;
begin
  if v_seller is null then
    raise exception 'seller_not_found';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_amount';
  end if;

  if lower(coalesce(p_method, 'pix')) = 'pix' then
    select coalesce(nullif(value #>> '{}', '')::integer, 299) into v_setting_bps
    from public.settings
    where key = 'pix_payout_fee_bps';
    v_fee_bps := greatest(0, least(coalesce(v_setting_bps, 299), 5000));

    -- Minimum fee per Pix payout (default R$ 1,00).
    select coalesce(nullif(value #>> '{}', '')::integer, 100) into v_setting_min_fee
    from public.settings
    where key = 'pix_payout_min_fee_cents';
    v_min_fee := greatest(0, coalesce(v_setting_min_fee, 100));
  end if;

  v_fee := round(p_amount_cents * v_fee_bps / 10000.0)::integer;
  v_fee := greatest(v_fee, least(v_min_fee, p_amount_cents));
  v_net := p_amount_cents - v_fee;

  if v_net <= 0 then
    raise exception 'invalid_amount';
  end if;

  select * into v_balance from public.seller_balances where seller_id = v_seller for update;
  if not found or v_balance.available_cents < p_amount_cents then
    raise exception 'insufficient_balance';
  end if;

  update public.seller_balances
  set available_cents = available_cents - p_amount_cents,
      pending_cents = pending_cents + p_amount_cents,
      updated_at = now()
  where seller_id = v_seller;

  insert into public.seller_payouts (id, seller_id, amount_cents, fee_bps, fee_cents, net_cents, status, method)
  values (v_payout_id, v_seller, p_amount_cents, v_fee_bps, v_fee, v_net, 'requested', p_method);

  insert into public.notifications (user_id, type, title, message, link)
  select s.user_id, 'payout', 'Saque solicitado',
    'Sua solicitação foi registrada e está em análise. Valor líquido previsto: ' ||
      (v_net / 100.0)::text || ' BRL.', '/dashboard/withdrawals'
  from public.sellers s where s.id = v_seller;

  return v_payout_id;
end;
$$;

revoke all on function public.request_payout(integer, text) from public;
revoke all on function public.request_payout(integer, text) from anon;
grant execute on function public.request_payout(integer, text) to authenticated;
grant execute on function public.request_payout(integer, text) to service_role;

-- ----------------------------------------------------------------------------
-- Admin payout review
--   Approval moves pending -> total_withdrawn. Rejection returns pending ->
--   available. Both run in a single transaction so balances never drift.
-- ----------------------------------------------------------------------------
create or replace function public.process_payout(
  p_payout_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout record;
  v_seller_user uuid;
  v_fee integer := 0;
  v_net integer := 0;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'not_authorized';
  end if;

  select * into v_payout from public.seller_payouts where id = p_payout_id for update;
  if not found then
    raise exception 'payout_not_found';
  end if;
  if v_payout.status <> 'requested' then
    raise exception 'payout_not_pending';
  end if;

  v_fee := coalesce(v_payout.fee_cents, 0);
  v_net := coalesce(nullif(v_payout.net_cents, 0), v_payout.amount_cents - v_fee);
  v_net := greatest(0, least(v_net, v_payout.amount_cents));

  if p_approve then
    update public.seller_payouts
    set status = 'paid', processed_at = now()
    where id = p_payout_id;

    -- The gross amount leaves pending; only the net amount was paid to the
    -- seller via Pix. The fee portion is platform revenue (recorded below).
    update public.seller_balances
    set pending_cents = greatest(0, pending_cents - v_payout.amount_cents),
        total_withdrawn_cents = total_withdrawn_cents + v_net,
        updated_at = now()
    where seller_id = v_payout.seller_id;

    if v_fee > 0 then
      insert into public.transactions (user_id, type, amount_cents, description, metadata)
      select u.id, 'payout_fee', v_fee, 'Taxa de saque Pix LOOTARA',
        jsonb_build_object('payout_id', p_payout_id, 'fee_bps', coalesce(v_payout.fee_bps, 299))
      from public.user_roles ur
      join public.users u on u.id = ur.user_id
      where ur.role = 'admin'
      limit 1;
    end if;
  else
    update public.seller_payouts
    set status = 'rejected',
        rejection_reason = coalesce(nullif(trim(both from coalesce(p_reason, '')), ''), 'Rejeitado pelo administrador'),
        processed_at = now()
    where id = p_payout_id;

    update public.seller_balances
    set pending_cents = greatest(0, pending_cents - v_payout.amount_cents),
        available_cents = available_cents + v_payout.amount_cents,
        updated_at = now()
    where seller_id = v_payout.seller_id;
  end if;

  select user_id into v_seller_user from public.sellers where id = v_payout.seller_id;

  insert into public.notifications (user_id, type, title, message, link)
  values (
    v_seller_user,
    'payout',
    case when p_approve then 'Saque aprovado' else 'Saque rejeitado' end,
    case
      when p_approve then 'Seu saque líquido de ' || (v_net / 100.0)::text || ' BRL foi enviado.'
      else 'Seu saque não foi aprovado. O valor voltou para o saldo disponível.'
    end,
    '/dashboard/withdrawals'
  );
end;
$$;

revoke all on function public.process_payout(uuid, boolean, text) from public;
revoke all on function public.process_payout(uuid, boolean, text) from anon;
grant execute on function public.process_payout(uuid, boolean, text) to authenticated;
grant execute on function public.process_payout(uuid, boolean, text) to service_role;

-- ----------------------------------------------------------------------------
-- Platform fee withdrawal (owner-only: marconista2301@gmail.com)
--   Available = delivered-sale commissions + collected Pix payout fees
--   minus fee withdrawals already requested/paid.
-- ----------------------------------------------------------------------------
create or replace function public.request_platform_fee_withdrawal(
  p_amount_cents integer,
  p_pix_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_commissions integer := 0;
  v_payout_fees integer := 0;
  v_requested integer := 0;
  v_available integer := 0;
  v_withdrawal_id uuid := gen_random_uuid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_amount';
  end if;
  if p_pix_key is null or btrim(p_pix_key) = '' then
    raise exception 'invalid_pix_key';
  end if;

  select lower(email) into v_email from public.users where id = v_user;
  if v_email is distinct from 'marconista2301@gmail.com'
     or not public.has_role(v_user, 'admin') then
    raise exception 'not_authorized';
  end if;

  perform pg_advisory_xact_lock(hashtext('platform_fee_withdrawal'));

  select coalesce(sum(cr.commission_cents), 0) into v_commissions
  from public.commission_records cr
  join public.orders o on o.id = cr.order_id
  where o.status = 'delivered';

  select coalesce(sum(amount_cents), 0) into v_payout_fees
  from public.transactions
  where type = 'payout_fee' and status = 'completed';

  select coalesce(sum(amount_cents), 0) into v_requested
  from public.platform_fee_withdrawals
  where status in ('requested', 'processing', 'paid');

  v_available := v_commissions + v_payout_fees - v_requested;

  if p_amount_cents > v_available then
    raise exception 'insufficient_balance';
  end if;

  insert into public.platform_fee_withdrawals (id, requested_by, amount_cents, pix_key, status)
  values (v_withdrawal_id, v_user, p_amount_cents, btrim(p_pix_key), 'requested');

  return v_withdrawal_id;
end;
$$;

revoke all on function public.request_platform_fee_withdrawal(integer, text) from public;
revoke all on function public.request_platform_fee_withdrawal(integer, text) from anon;
grant execute on function public.request_platform_fee_withdrawal(integer, text) to authenticated;
grant execute on function public.request_platform_fee_withdrawal(integer, text) to service_role;

-- ----------------------------------------------------------------------------
-- Become a seller
--   user_roles cannot be written directly by clients (RLS), so seller roles are
--   granted here, inside a SECURITY DEFINER function owned by postgres.
-- ----------------------------------------------------------------------------
create or replace function public.become_seller(p_store_name text, p_store_slug text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_seller uuid;
  v_slug text;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  if p_store_name is null or char_length(trim(both from p_store_name)) < 2 then
    raise exception 'invalid_store_name';
  end if;

  select id into v_seller from public.sellers where user_id = v_user;
  if v_seller is not null then
    insert into public.user_roles (user_id, role)
    values (v_user, 'seller')
    on conflict (user_id, role) do nothing;
    return v_seller;
  end if;

  insert into public.sellers (user_id, status, display_name)
  values (v_user, 'active', trim(both from p_store_name))
  returning id into v_seller;

  insert into public.user_roles (user_id, role)
  values (v_user, 'seller')
  on conflict (user_id, role) do nothing;

  insert into public.seller_balances (seller_id)
  values (v_seller)
  on conflict (seller_id) do nothing;

  v_slug := lower(trim(both from coalesce(nullif(trim(both from coalesce(p_store_slug, '')), ''), p_store_name)));
  v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if v_slug = '' then
    v_slug := 'loja';
  end if;
  if exists (select 1 from public.seller_stores where slug = v_slug) then
    v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  end if;

  insert into public.seller_stores (seller_id, name, slug)
  values (v_seller, trim(both from p_store_name), v_slug)
  on conflict (seller_id) do nothing;

  return v_seller;
end;
$$;

revoke all on function public.become_seller(text, text) from public;
revoke all on function public.become_seller(text, text) from anon;
grant execute on function public.become_seller(text, text) to authenticated;
grant execute on function public.become_seller(text, text) to service_role;

-- ----------------------------------------------------------------------------
-- Public profile view (safe columns only)
-- ----------------------------------------------------------------------------
create or replace view public.public_profiles
with (security_invoker = false)
as
select id, username, display_name, avatar_url, bio, created_at
from public.users;

grant select on public.public_profiles to anon, authenticated;

-- Public seller card: never exposes tax/payout columns.
create or replace view public.public_sellers
with (security_invoker = false)
as
select id, display_name, status, verified_at, created_at
from public.sellers
where status = 'active';

grant select on public.public_sellers to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.user_profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.sellers enable row level security;
alter table public.seller_stores enable row level security;
alter table public.product_categories enable row level security;
alter table public.game_platforms enable row level security;
alter table public.products enable row level security;
alter table public.product_files enable row level security;
alter table public.product_versions enable row level security;
alter table public.product_compatibility enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.coupons enable row level security;
alter table public.affiliate_accounts enable row level security;
alter table public.affiliate_links enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.digital_keys enable row level security;
alter table public.topups enable row level security;
alter table public.reviews enable row level security;
alter table public.favorites enable row level security;
alter table public.downloads enable row level security;
alter table public.transactions enable row level security;
alter table public.commission_records enable row level security;
alter table public.seller_balances enable row level security;
alter table public.seller_payouts enable row level security;
alter table public.affiliate_commissions enable row level security;
alter table public.notifications enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.banners enable row level security;
alter table public.settings enable row level security;

-- ============================ PUBLIC READ (anon + authenticated) =============
-- These policies deliberately never call has_role().
-- Public catalog only exposes products from active sellers and active stores.
-- public_sellers is a SECURITY DEFINER view, so this check never depends on the
-- caller being able to read the protected sellers table.
create policy "products public read active" on public.products
  for select to anon, authenticated
  using (
    status = 'active'
    and exists (
      select 1 from public.public_sellers ps where ps.id = products.seller_id
    )
    and (
      store_id is null
      or exists (
        select 1 from public.seller_stores st
        where st.id = products.store_id and st.status = 'active'
      )
    )
  );

create policy "categories public read active" on public.product_categories
  for select to anon, authenticated
  using (is_active = true);

create policy "platforms public read active" on public.game_platforms
  for select to anon, authenticated
  using (is_active = true);

create policy "stores public read active" on public.seller_stores
  for select to anon, authenticated
  using (
    status = 'active'
    and exists (
      select 1 from public.public_sellers ps where ps.id = seller_stores.seller_id
    )
  );

create policy "product files public read" on public.product_files
  for select to anon, authenticated
  using (is_public = true);

create policy "product versions public read" on public.product_versions
  for select to anon, authenticated
  using (true);

create policy "product compatibility public read" on public.product_compatibility
  for select to anon, authenticated
  using (true);

create policy "reviews public read visible" on public.reviews
  for select to anon, authenticated
  using (is_visible = true);

create policy "posts public read published" on public.posts
  for select to anon, authenticated
  using (status = 'published');

create policy "comments public read visible" on public.comments
  for select to anon, authenticated
  using (is_visible = true);

create policy "banners public read active" on public.banners
  for select to anon, authenticated
  using (
    is_active = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
  );

create policy "settings public read" on public.settings
  for select to anon, authenticated
  using (is_public = true);

-- ============================ OWNER POLICIES (authenticated) =================
create policy "users read own" on public.users
  for select to authenticated
  using (id = auth.uid());

create policy "users update own" on public.users
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "profiles read own" on public.user_profiles
  for select to authenticated
  using (user_id = auth.uid());

create policy "profiles insert own" on public.user_profiles
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "profiles update own" on public.user_profiles
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "roles read own" on public.user_roles
  for select to authenticated
  using (user_id = auth.uid());

create policy "sellers read own" on public.sellers
  for select to authenticated
  using (user_id = auth.uid());

create policy "sellers insert own" on public.sellers
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "sellers update own" on public.sellers
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "stores read own" on public.seller_stores
  for select to authenticated
  using (seller_id = public.current_seller_id());

create policy "stores insert own" on public.seller_stores
  for insert to authenticated
  with check (seller_id = public.current_seller_id());

create policy "stores update own" on public.seller_stores
  for update to authenticated
  using (seller_id = public.current_seller_id())
  with check (seller_id = public.current_seller_id());

create policy "stores delete own" on public.seller_stores
  for delete to authenticated
  using (seller_id = public.current_seller_id());

create policy "products read own" on public.products
  for select to authenticated
  using (seller_id = public.current_seller_id());

create policy "products insert own" on public.products
  for insert to authenticated
  with check (seller_id = public.current_seller_id());

create policy "products update own" on public.products
  for update to authenticated
  using (seller_id = public.current_seller_id())
  with check (seller_id = public.current_seller_id());

create policy "products delete own" on public.products
  for delete to authenticated
  using (seller_id = public.current_seller_id());

create policy "product files read own" on public.product_files
  for select to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = product_files.product_id
      and p.seller_id = public.current_seller_id()
  ));

create policy "product files write own" on public.product_files
  for all to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = product_files.product_id
      and p.seller_id = public.current_seller_id()
  ))
  with check (exists (
    select 1 from public.products p
    where p.id = product_files.product_id
      and p.seller_id = public.current_seller_id()
  ));

create policy "product versions write own" on public.product_versions
  for all to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = product_versions.product_id
      and p.seller_id = public.current_seller_id()
  ))
  with check (exists (
    select 1 from public.products p
    where p.id = product_versions.product_id
      and p.seller_id = public.current_seller_id()
  ));

create policy "product compatibility write own" on public.product_compatibility
  for all to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = product_compatibility.product_id
      and p.seller_id = public.current_seller_id()
  ))
  with check (exists (
    select 1 from public.products p
    where p.id = product_compatibility.product_id
      and p.seller_id = public.current_seller_id()
  ));

create policy "carts own" on public.carts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "cart items own" on public.cart_items
  for all to authenticated
  using (exists (
    select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = auth.uid()
  ));

create policy "coupons seller manage" on public.coupons
  for all to authenticated
  using (seller_id = public.current_seller_id())
  with check (seller_id = public.current_seller_id());

create policy "affiliate accounts own" on public.affiliate_accounts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "affiliate links own" on public.affiliate_links
  for all to authenticated
  using (exists (
    select 1 from public.affiliate_accounts a
    where a.id = affiliate_links.affiliate_id and a.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.affiliate_accounts a
    where a.id = affiliate_links.affiliate_id and a.user_id = auth.uid()
  ));

create policy "orders buyer read" on public.orders
  for select to authenticated
  using (buyer_id = auth.uid());

create policy "orders seller read" on public.orders
  for select to authenticated
  using (public.is_order_seller(id));

create policy "order items buyer read" on public.order_items
  for select to authenticated
  using (public.is_order_buyer(order_id));

create policy "order items seller read" on public.order_items
  for select to authenticated
  using (seller_id = public.current_seller_id());

create policy "payments buyer read" on public.payments
  for select to authenticated
  using (public.is_order_buyer(order_id));

create policy "payments seller read" on public.payments
  for select to authenticated
  using (public.is_order_seller(order_id));

create policy "payment events admin only" on public.payment_events
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create policy "digital keys buyer read" on public.digital_keys
  for select to authenticated
  using (public.is_order_item_buyer(assigned_order_item_id));

create policy "digital keys seller read" on public.digital_keys
  for select to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = digital_keys.product_id and p.seller_id = public.current_seller_id()
  ));

create policy "digital keys seller write" on public.digital_keys
  for all to authenticated
  using (exists (
    select 1 from public.products p
    where p.id = digital_keys.product_id and p.seller_id = public.current_seller_id()
  ))
  with check (exists (
    select 1 from public.products p
    where p.id = digital_keys.product_id and p.seller_id = public.current_seller_id()
  ));

create policy "topups buyer read" on public.topups
  for select to authenticated
  using (public.is_order_item_buyer(order_item_id));

create policy "reviews insert own" on public.reviews
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "reviews update own" on public.reviews
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "reviews delete own" on public.reviews
  for delete to authenticated
  using (user_id = auth.uid());

create policy "favorites own" on public.favorites
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "downloads own" on public.downloads
  for select to authenticated
  using (user_id = auth.uid());

create policy "transactions own" on public.transactions
  for select to authenticated
  using (user_id = auth.uid());

create policy "commissions seller read" on public.commission_records
  for select to authenticated
  using (seller_id = public.current_seller_id());

create policy "balances seller read" on public.seller_balances
  for select to authenticated
  using (seller_id = public.current_seller_id());

create policy "payouts seller read" on public.seller_payouts
  for select to authenticated
  using (seller_id = public.current_seller_id());

alter table public.platform_fee_withdrawals enable row level security;

create policy "platform fee withdrawals owner" on public.platform_fee_withdrawals
  for all to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    and exists (
      select 1 from public.users u
      where u.id = auth.uid() and lower(u.email) = 'marconista2301@gmail.com'
    )
  )
  with check (
    public.has_role(auth.uid(), 'admin')
    and exists (
      select 1 from public.users u
      where u.id = auth.uid() and lower(u.email) = 'marconista2301@gmail.com'
    )
  );

grant select, insert, update, delete on public.platform_fee_withdrawals to authenticated;
grant select, insert, update, delete on public.platform_fee_withdrawals to service_role;

create policy "affiliate commissions own" on public.affiliate_commissions
  for select to authenticated
  using (exists (
    select 1 from public.affiliate_accounts a
    where a.id = affiliate_commissions.affiliate_id and a.user_id = auth.uid()
  ));

create policy "notifications own" on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

create policy "notifications update own" on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "posts author manage" on public.posts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "comments author manage" on public.comments
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "reports insert own" on public.reports
  for insert to authenticated
  with check (reporter_id = auth.uid());

create policy "reports read own" on public.reports
  for select to authenticated
  using (reporter_id = auth.uid());

-- ============================ ADMIN POLICIES (authenticated only) ===========
-- Every policy below is TO authenticated. None is reachable by anon.
do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'user_profiles', 'user_roles', 'sellers', 'seller_stores',
    'product_categories', 'game_platforms', 'products', 'product_files',
    'product_versions', 'product_compatibility', 'carts', 'cart_items',
    'coupons', 'affiliate_accounts', 'affiliate_links', 'orders', 'order_items',
    'payments', 'payment_events', 'digital_keys', 'topups', 'reviews',
    'favorites', 'downloads', 'transactions', 'commission_records',
    'seller_balances', 'seller_payouts', 'affiliate_commissions',
    'notifications', 'posts', 'comments', 'reports', 'banners', 'settings'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || ' admin all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.has_role(auth.uid(), ''admin'')) with check (public.has_role(auth.uid(), ''admin''))',
      t || ' admin all', t
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Grants
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
grant usage, select on all sequences in schema public to authenticated;

-- Functions default to EXECUTE for PUBLIC. Remove that first, then grant only
-- the roles that need each function.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;

-- has_role is never available to anonymous requests.
revoke execute on function public.has_role(uuid, public.app_role) from anon;
revoke execute on function public.current_seller_id() from anon;
revoke execute on function public.create_order(jsonb, jsonb) from anon;
revoke execute on function public.request_payout(integer, text) from anon;

-- Only the payment webhook (service_role) may fulfill orders.
revoke execute on function public.fulfill_order(uuid) from authenticated;
grant execute on function public.fulfill_order(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Storage buckets and policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('product-images', 'product-images', true, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('avatars', 'avatars', true, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('banners', 'banners', true, 10485760, array['image/png', 'image/jpeg', 'image/webp']),
  ('product-files', 'product-files', false, 524288000, null)
on conflict (id) do nothing;

do $$
begin
  drop policy if exists "public read product images" on storage.objects;
  create policy "public read product images" on storage.objects
    for select to anon, authenticated
    using (bucket_id in ('product-images', 'avatars', 'banners'));

  drop policy if exists "authenticated upload product images" on storage.objects;
  create policy "authenticated upload product images" on storage.objects
    for insert to authenticated
    with check (
      bucket_id in ('product-images', 'avatars', 'banners')
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "owner update product images" on storage.objects;
  create policy "owner update product images" on storage.objects
    for update to authenticated
    using (
      bucket_id in ('product-images', 'avatars', 'banners')
      and (storage.foldername(name))[1] = auth.uid()::text
    )
    with check (
      bucket_id in ('product-images', 'avatars', 'banners')
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "owner delete product images" on storage.objects;
  create policy "owner delete product images" on storage.objects
    for delete to authenticated
    using (
      bucket_id in ('product-images', 'avatars', 'banners')
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  drop policy if exists "seller upload product files" on storage.objects;
  create policy "seller upload product files" on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'product-files'
      and public.current_seller_id() is not null
      and (storage.foldername(name))[1] = public.current_seller_id()::text
    );

  drop policy if exists "seller read product files" on storage.objects;
  create policy "seller read product files" on storage.objects
    for select to authenticated
    using (
      bucket_id = 'product-files'
      and (storage.foldername(name))[1] = public.current_seller_id()::text
    );

  drop policy if exists "seller delete product files" on storage.objects;
  create policy "seller delete product files" on storage.objects
    for delete to authenticated
    using (
      bucket_id = 'product-files'
      and (storage.foldername(name))[1] = public.current_seller_id()::text
    );
end $$;

-- ----------------------------------------------------------------------------
-- Seed: real categories/platforms only (no fake products)
-- ----------------------------------------------------------------------------
insert into public.product_categories (name, slug, kind, icon, sort_order)
values
  ('Minecraft Java Mods', 'minecraft-java-mods', 'mod', 'Blocks', 10),
  ('Minecraft Bedrock Addons', 'minecraft-bedrock-addons', 'mod', 'Boxes', 20),
  ('Shaders', 'shaders', 'mod', 'Sun', 30),
  ('Resource Packs', 'resource-packs', 'resource', 'Palette', 40),
  ('Texture Packs', 'texture-packs', 'resource', 'Image', 50),
  ('Maps', 'maps', 'mod', 'Map', 60),
  ('Skins', 'skins', 'resource', 'Shirt', 70),
  ('Modpacks', 'modpacks', 'mod', 'Package', 80),
  ('Server Plugins', 'server-plugins', 'resource', 'Plug', 90),
  ('Builds', 'builds', 'resource', 'Hammer', 100),
  ('Datapacks', 'datapacks', 'mod', 'Database', 110),
  ('Ferramentas para Servidores', 'ferramentas-servidores', 'resource', 'Wrench', 120),
  ('GTA V Mods', 'gta-v-mods', 'mod', 'Car', 130),
  ('FiveM Resources', 'fivem-resources', 'resource', 'Network', 140),
  ('Roblox Assets', 'roblox-assets', 'resource', 'Gamepad2', 150),
  ('Terraria Mods', 'terraria-mods', 'mod', 'Trees', 160),
  ('Stardew Valley Mods', 'stardew-valley-mods', 'mod', 'Sprout', 170),
  ('The Sims Mods', 'the-sims-mods', 'mod', 'Home', 180),
  ('Skyrim Mods', 'skyrim-mods', 'mod', 'Swords', 190),
  ('Fallout Mods', 'fallout-mods', 'mod', 'Radiation', 200),
  ('PC Games', 'pc-games', 'game', 'Monitor', 210),
  ('Steam', 'steam', 'gift_card', 'Gamepad2', 220),
  ('Epic Games', 'epic-games', 'gift_card', 'Store', 230),
  ('PlayStation', 'playstation', 'gift_card', 'Gamepad', 240),
  ('Xbox', 'xbox', 'gift_card', 'Gamepad2', 250),
  ('Nintendo', 'nintendo', 'gift_card', 'Gamepad', 260),
  ('Gift Cards', 'gift-cards', 'gift_card', 'CreditCard', 270),
  ('Recargas', 'recargas', 'topup', 'Zap', 280),
  ('RPG', 'rpg', 'game', 'Swords', 290),
  ('FPS e Tiro', 'fps-e-tiro', 'game', 'Crosshair', 300),
  ('Aventura', 'aventura', 'game', 'Map', 310),
  ('Ação', 'acao', 'game', 'Zap', 320),
  ('Corrida', 'corrida', 'game', 'Car', 330),
  ('Esportes', 'esportes', 'game', 'Trophy', 340),
  ('Simulação', 'simulacao', 'game', 'Monitor', 350),
  ('Estratégia', 'estrategia', 'game', 'Brain', 360),
  ('Terror', 'terror', 'game', 'Ghost', 370),
  ('Mundo Aberto', 'mundo-aberto', 'game', 'Map', 380),
  ('Indie', 'indie', 'game', 'Sparkles', 390),
  ('Battle Royale', 'battle-royale', 'game', 'Crosshair', 400),
  ('DLCs e Expansões', 'dlcs-e-expansoes', 'game', 'PackagePlus', 410),
  ('Moedas de Jogos', 'moedas-de-jogos', 'topup', 'Coins', 420),
  ('Contas e Assinaturas', 'contas-e-assinaturas', 'digital', 'Crown', 430),
  ('Itens de Jogos', 'itens-de-jogos', 'digital', 'Gem', 440),
  ('Skins e Cosméticos', 'skins-e-cosmeticos', 'digital', 'Sparkles', 450),
  ('Software e Licenças', 'software-e-licencas', 'digital', 'Monitor', 460),
  ('Cursos de Jogos', 'cursos-de-jogos', 'digital', 'GraduationCap', 470),
  ('E-books de Games', 'ebooks-de-games', 'digital', 'BookOpen', 480),
  ('Guias e Tutoriais', 'guias-e-tutoriais', 'digital', 'BookOpen', 490),
  ('Trilhas e Áudio', 'trilhas-e-audio', 'digital', 'Music', 500),
  ('Filmes e Animação', 'filmes-e-animacao', 'digital', 'Clapperboard', 510),
  ('VR e Realidade Virtual', 'vr-e-realidade-virtual', 'game', 'Glasses', 520),
  ('Mobile Games', 'mobile-games', 'game', 'Smartphone', 530),
  ('Jogos Retrô', 'jogos-retro', 'game', 'Gamepad2', 540),
  ('Seguidores', 'seguidores', 'digital', 'Users', 550)
on conflict (slug) do nothing;

insert into public.game_platforms (name, slug)
values
  ('PC', 'pc'),
  ('Steam', 'steam'),
  ('Epic Games', 'epic-games'),
  ('PlayStation', 'playstation'),
  ('Xbox', 'xbox'),
  ('Nintendo', 'nintendo'),
  ('Roblox', 'roblox'),
  ('Mobile', 'mobile')
on conflict (slug) do nothing;

insert into public.settings (key, value, is_public)
values
  ('site_name', '"LOOTARA"'::jsonb, true),
  ('site_slogan', '"YOUR GAMING UNIVERSE."'::jsonb, true),
  ('platform_commission_bps', '500'::jsonb, true),
  ('pix_payout_fee_bps', '299'::jsonb, true),
  ('pix_payout_min_fee_cents', '100'::jsonb, true),
  ('modrinth_product_price_cents', '990'::jsonb, true),
  ('topix_markup_percent', '20'::jsonb, true),
  ('currency', '"BRL"'::jsonb, true),
  ('support_email', '"support@lootara.com"'::jsonb, true)
on conflict (key) do nothing;

commit;
