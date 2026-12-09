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
