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
