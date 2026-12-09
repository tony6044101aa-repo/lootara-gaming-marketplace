-- ============================================================================
-- LOOTARA — PATCH CONSOLIDADO (aplicar uma única vez no banco atual)
-- Ordem: taxas (venda/saque) -> categorias -> entrega -> fornecedor -> mods -> saque das taxas
-- Cole tudo no SQL Editor do Supabase e clique em Run.
-- ============================================================================

-- ============================================================================
-- LOOTARA — comissão de venda 5,00% + taxa de saque Pix 2,99%
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- Idempotente nas partes principais; não altera pedidos/saques antigos além
-- de preencher net_cents = amount_cents nos registros sem taxa (fee = 0).
-- ============================================================================

begin;

-- Comissão por venda: sai do travamento em 199 bps para faixa configurável.
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.commission_records'::regclass
      and contype = 'c'
      and conname <> 'commission_records_rate_bps_range'
      and pg_get_constraintdef(oid) like '%rate_basis_points%'
  loop
    execute 'alter table public.commission_records drop constraint ' || quote_ident(r.conname);
  end loop;
end $$;

alter table public.commission_records
  alter column rate_basis_points set default 500;

-- Reexecutável: o bloco acima preserva esta constraint, então removemos
-- antes de recriar (evita o erro 42710 em uma segunda execução).
alter table public.commission_records
  drop constraint if exists commission_records_rate_bps_range;

alter table public.commission_records
  add constraint commission_records_rate_bps_range
  check (rate_basis_points between 0 and 5000);

-- Taxa de saque Pix: colunas de fee/líquido por solicitação.
alter table public.seller_payouts
  add column if not exists fee_bps integer not null default 299 check (fee_bps between 0 and 5000),
  add column if not exists fee_cents integer not null default 0 check (fee_cents >= 0),
  add column if not exists net_cents integer not null default 0 check (net_cents >= 0);

update public.seller_payouts
set fee_bps = 0,
    fee_cents = 0,
    net_cents = amount_cents
where net_cents = 0 and fee_cents = 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'seller_payouts_fee_net_check'
  ) then
    alter table public.seller_payouts
      add constraint seller_payouts_fee_net_check check (fee_cents + net_cents = amount_cents);
  end if;
end $$;

-- transactions.type passa a aceitar payout_fee.
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%purchase%'
  loop
    execute 'alter table public.transactions drop constraint ' || quote_ident(r.conname);
  end loop;
end $$;

alter table public.transactions
  add constraint transactions_type_check
  check (type in ('purchase', 'sale', 'commission', 'affiliate', 'payout', 'payout_fee', 'refund', 'topup'));

-- Settings oficiais (fonte usada pelas funções abaixo).
insert into public.settings (key, value, is_public)
values
  ('platform_commission_bps', '500'::jsonb, true),
  ('pix_payout_fee_bps', '299'::jsonb, true)
on conflict (key) do update
set value = excluded.value,
    is_public = excluded.is_public;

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

    -- Key-based products must have enough unused keys at checkout time.
    if exists (select 1 from public.digital_keys k where k.product_id = v_product.id) then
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
      unit_price_cents, quantity, total_cents, platform_fee_cents, seller_amount_cents
    )
    values (
      v_order_id, v_product.id, v_product.seller_id, v_product.name, v_product.type,
      v_product.price_cents, v_qty, v_line, v_fee, v_net
    )
    returning id into v_order_item_id;

    insert into public.commission_records (
      order_id, order_item_id, seller_id, gross_cents,
      rate_basis_points, commission_cents, seller_net_cents
    )
    values (
      v_order_id, v_order_item_id, v_product.seller_id, v_line,
      v_commission_bps, v_fee, v_net
    );
  end loop;

  delete from public.carts where user_id = v_user;

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, jsonb) from public;
revoke all on function public.create_order(jsonb, jsonb) from anon;
grant execute on function public.create_order(jsonb, jsonb) to authenticated;
grant execute on function public.create_order(jsonb, jsonb) to service_role;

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
  end if;

  v_fee := round(p_amount_cents * v_fee_bps / 10000.0)::integer;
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

commit;

-- ============================================================================
-- LOOTARA — mais opções de categorias no marketplace
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

insert into public.product_categories (name, slug, kind, icon, sort_order)
values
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
  ('Jogos Retrô', 'jogos-retro', 'game', 'Gamepad2', 540)
on conflict (slug) do nothing;

commit;

-- ============================================================================
-- LOOTARA — modos de entrega: automatic / semi / manual
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

-- ADD VALUE de enum não pode ficar dentro de transação.
alter type public.delivery_status add value if not exists 'awaiting_seller';

begin;

alter table public.products
  add column if not exists delivery_mode text not null default 'automatic'
    check (delivery_mode in ('automatic', 'semi', 'manual'));

alter table public.order_items
  add column if not exists delivery_mode text not null default 'automatic'
    check (delivery_mode in ('automatic', 'semi', 'manual'));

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

    insert into public.commission_records (
      order_id, order_item_id, seller_id, gross_cents,
      rate_basis_points, commission_cents, seller_net_cents
    )
    values (
      v_order_id, v_order_item_id, v_product.seller_id, v_line,
      v_commission_bps, v_fee, v_net
    );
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

commit;

-- ============================================================================
-- LOOTARA — produtos externos (fornecedor de contas) importados para venda
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

alter table public.products
  add column if not exists external_source text not null default 'internal'
    check (external_source in ('internal', 'legas')),
  add column if not exists external_game text,
  add column if not exists external_item_id text,
  add column if not exists external_base_price_cents integer
    check (external_base_price_cents is null or external_base_price_cents >= 0);

create unique index if not exists products_external_item_uidx
  on public.products (external_item_id)
  where external_item_id is not null;

commit;

-- ============================================================================
-- LOOTARA — saque das taxas da plataforma (painel restrito ao dono)
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

create table if not exists public.platform_fee_withdrawals (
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
create index if not exists platform_fee_withdrawals_created_idx
  on public.platform_fee_withdrawals (created_at desc);

alter table public.platform_fee_withdrawals enable row level security;

drop policy if exists "platform fee withdrawals owner" on public.platform_fee_withdrawals;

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

commit;

-- ============================================================================
-- LOOTARA — produtos importados do catálogo externo de mods (fonte externa)
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

alter table public.products
  drop constraint if exists products_external_source_check;

alter table public.products
  add constraint products_external_source_check
  check (external_source in ('internal', 'legas', 'modrinth'));

insert into public.settings (key, value, is_public)
values ('modrinth_product_price_cents', '990'::jsonb, true)
on conflict (key) do nothing;

commit;

-- ============================================================================
-- LOOTARA — categoria Seguidores (produtos de redes sociais)
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

insert into public.product_categories (name, slug, kind, icon, sort_order)
values ('Seguidores', 'seguidores', 'digital', 'Users', 550)
on conflict (slug) do nothing;

commit;

-- ============================================================================
-- LOOTARA — produtos do fornecedor de recargas (Topix): origem + margem
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

alter table public.products
  drop constraint if exists products_external_source_check;

alter table public.products
  add constraint products_external_source_check
  check (external_source in ('internal', 'legas', 'modrinth', 'topix'));

insert into public.settings (key, value, is_public)
values ('topix_markup_percent', '20'::jsonb, true)
on conflict (key) do nothing;

commit;

-- ============================================================================
-- LOOTARA — comissão só após pagamento aprovado
-- Rode este arquivo inteiro no SQL Editor (uma vez). Idempotente.
-- 1) Remove o lançamento prematuro criado na criação do pedido pendente.
-- 2) create_order deixa de lançar comissão; o lançamento passa a ser feito
--    por record_order_commissions() quando o pagamento é aprovado
--    (webhook do Stripe) ou o pedido gratuito é confirmado.
-- ============================================================================

begin;

-- Garante um lançamento por item (idempotência em retries do webhook).
delete from public.commission_records c
using public.commission_records d
where c.order_item_id = d.order_item_id
  and c.created_at > d.created_at;

create unique index if not exists commission_records_order_item_uidx
  on public.commission_records (order_item_id);

-- Apaga comissões prematuras de pedidos ainda não pagos.
delete from public.commission_records cr
using public.orders o
where cr.order_id = o.id
  and o.status = 'pending'
  and o.paid_at is null;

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


commit;

-- ============================================================================
-- LOOTARA - taxa minima de R$ 1,00 no saque via Pix
-- Rode este arquivo inteiro no SQL Editor (uma vez). Idempotente.
-- Mantem a taxa de 2,99% e aplica o piso de R$ 1,00 por saque Pix.
-- ============================================================================

begin;

insert into public.settings (key, value, is_public)
values ('pix_payout_min_fee_cents', '100'::jsonb, true)
on conflict (key) do nothing;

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

commit;
