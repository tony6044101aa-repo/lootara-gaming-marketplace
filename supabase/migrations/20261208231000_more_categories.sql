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
