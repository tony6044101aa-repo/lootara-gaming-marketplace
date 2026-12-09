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
