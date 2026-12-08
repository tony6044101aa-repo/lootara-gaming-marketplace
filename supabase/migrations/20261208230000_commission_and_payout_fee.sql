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
