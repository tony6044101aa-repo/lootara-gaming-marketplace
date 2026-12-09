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
