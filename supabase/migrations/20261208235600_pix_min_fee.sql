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
