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
