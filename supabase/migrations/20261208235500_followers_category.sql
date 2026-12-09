-- ============================================================================
-- LOOTARA — categoria Seguidores (produtos de redes sociais)
-- Aplicar no SQL Editor do Supabase sobre o banco já criado.
-- ============================================================================

begin;

insert into public.product_categories (name, slug, kind, icon, sort_order)
values ('Seguidores', 'seguidores', 'digital', 'Users', 550)
on conflict (slug) do nothing;

commit;
