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
