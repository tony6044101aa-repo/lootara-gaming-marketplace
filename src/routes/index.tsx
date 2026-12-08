import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgePercent,
  Blocks,
  BookOpen,
  Boxes,
  Brain,
  Car,
  Clapperboard,
  Coins,
  CreditCard,
  Crosshair,
  Crown,
  Database,
  Gamepad,
  Gamepad2,
  Gem,
  Ghost,
  Gift,
  Glasses,
  GraduationCap,
  Hammer,
  Home,
  Image as ImageIcon,
  Map,
  Monitor,
  Music,
  Network,
  Package,
  PackagePlus,
  Palette,
  Plug,
  Radiation,
  ShieldCheck,
  Shirt,
  Smartphone,
  Sparkles,
  Sprout,
  Star,
  Store,
  Sun,
  Trees,
  Trophy,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { ProductCard } from "@/components/shared/product-card";
import { DbError, EmptyState, SectionHeading } from "@/components/shared/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchCategories, fetchProducts, fetchStores } from "@/lib/catalog";
import type { Product } from "@/lib/db";
import { formatBRL } from "@/lib/format";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LOOTARA — Your Gaming Universe" },
      {
        name: "description",
        content:
          "Mods, games, digital items and everything gamers need. Marketplace gamer com entrega automática, vendedores independentes e comissão fixa de 5,00%.",
      },
      { property: "og:title", content: "LOOTARA — Your Gaming Universe" },
      {
        property: "og:description",
        content: "Mods, games, gift cards, recargas e conteúdos digitais com entrega automática.",
      },
    ],
  }),
  component: HomePage,
});

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Blocks,
  Boxes,
  Sun,
  Palette,
  Image: ImageIcon,
  Map,
  Shirt,
  Package,
  Plug,
  Hammer,
  Database,
  Wrench,
  Car,
  Network,
  Gamepad2,
  Trees,
  Sprout,
  Home,
  Swords: ShieldCheck,
  Radiation,
  Monitor,
  Store,
  Gamepad,
  CreditCard,
  Zap,
  Gift,
  Crosshair,
  Trophy,
  Brain,
  Ghost,
  PackagePlus,
  Coins,
  Crown,
  Gem,
  GraduationCap,
  BookOpen,
  Music,
  Clapperboard,
  Glasses,
  Smartphone,
};

function HomePage() {
  const productsQuery = useQuery({
    queryKey: ["home", "products"],
    queryFn: () => fetchProducts({ limit: 100 }),
    retry: false,
    staleTime: 60_000,
  });
  const categoriesQuery = useQuery({
    queryKey: ["home", "categories"],
    queryFn: fetchCategories,
    retry: false,
    staleTime: 300_000,
  });
  const storesQuery = useQuery({
    queryKey: ["home", "stores"],
    queryFn: () => fetchStores(6),
    retry: false,
    staleTime: 120_000,
  });

  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const stores = storesQuery.data ?? [];

  const bySales = [...products].sort((a, b) => b.sales_count - a.sales_count);
  const featured = products.filter((product) => product.is_featured).slice(0, 8);
  const mods = bySales.filter((product) => product.type === "mod").slice(0, 8);
  const games = bySales.filter((product) => product.type === "game").slice(0, 8);
  const giftCards = products.filter((product) => product.type === "gift_card").slice(0, 8);
  const topups = products.filter((product) => product.type === "topup").slice(0, 8);
  const free = products.filter((product) => product.price_cents === 0).slice(0, 8);
  const newest = products.slice(0, 8);
  const bestsellers = bySales.slice(0, 8);
  const offers = products
    .filter((product) => product.compare_at_cents && product.compare_at_cents > product.price_cents)
    .slice(0, 8);

  const error = productsQuery.error ?? categoriesQuery.error ?? storesQuery.error;
  const loading = productsQuery.isLoading;

  return (
    <div>
      <Hero products={products.slice(0, 3)} categories={categories.slice(0, 8)} />

      <div className="mx-auto max-w-7xl space-y-16 px-4 pb-20 pt-14 sm:px-6 lg:px-8">
        {error && <DbError error={error} />}

        <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-[radial-gradient(circle_at_15%_20%,rgba(124,255,78,0.16),transparent_45%),radial-gradient(circle_at_85%_80%,rgba(77,141,255,0.15),transparent_50%)] bg-card p-6 sm:p-8">
          <div className="flex flex-col items-center gap-5 text-center md:flex-row md:text-left">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary/15 text-primary">
              <Blocks className="size-7" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-primary">
                Catálogo de Minecraft
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold">Baixar mods de Minecraft</h2>
              <p className="mx-auto mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground md:mx-0">
                Busque mods, modpacks, resource packs e shaders por loader e versão do jogo, com
                licença e autoria do criador preservadas.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 md:justify-start">
              <Button asChild>
                <Link to="/mods">
                  Explorar mods
                  <ArrowRight className="ml-2 size-4" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/marketplace">Marketplace</Link>
              </Button>
            </div>
          </div>
        </section>

        {categories.length > 0 && (
          <section>
            <SectionHeading
              title="Explore por categoria"
              description="Encontre exatamente o que o seu setup precisa."
              href="/marketplace"
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {categories.slice(0, 12).map((category) => {
                const Icon = CATEGORY_ICONS[category.icon ?? ""] ?? Gamepad2;
                return (
                  <Link
                    key={category.id}
                    to="/marketplace"
                    search={{ category: category.slug }}
                    className="group flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card px-3.5 py-4 text-center transition hover:border-primary/40 hover:bg-accent"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                      <Icon className="size-4" />
                    </span>
                    <span className="max-w-full truncate text-center text-sm font-medium">
                      {category.name}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-72 rounded-2xl" />
            ))}
          </div>
        ) : products.length === 0 && !error ? (
          <EmptyState
            title="O marketplace está pronto para receber os primeiros produtos"
            description="Ainda não há produtos publicados. Crie sua conta, abra sua loja e publique o primeiro mod, game ou recurso digital da LOOTARA."
            icon={Sparkles}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link to="/register">Criar conta</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/seller">Começar a vender</Link>
                </Button>
              </div>
            }
          />
        ) : (
          <>
            {featured.length > 0 && (
              <ProductSection
                title="Produtos em destaque"
                description="Selecionados pela curadoria LOOTARA."
                products={featured}
                href="/marketplace?sort=rating"
              />
            )}
            {offers.length > 0 && (
              <ProductSection
                title="Ofertas especiais"
                description="Descontos ativos publicados pelos criadores."
                products={offers}
                icon={BadgePercent}
                href="/marketplace?sort=price_asc"
              />
            )}
            {mods.length > 0 && (
              <ProductSection
                title="Mods populares"
                description="Minecraft, FiveM, Skyrim e muito mais."
                products={mods}
                href="/marketplace?type=mod&sort=bestsellers"
              />
            )}
            {games.length > 0 && (
              <ProductSection
                title="Jogos digitais mais vendidos"
                description="Chaves e licenças com entrega automática."
                products={games}
                href="/marketplace?type=game&sort=bestsellers"
              />
            )}
            {giftCards.length > 0 && (
              <ProductSection
                title="Gift Cards"
                description="Steam, PlayStation, Xbox, Nintendo e outras plataformas."
                products={giftCards}
                href="/marketplace?type=gift_card"
              />
            )}
            {topups.length > 0 && (
              <ProductSection
                title="Recargas"
                description="Créditos e moedas virtuais entregues após o pagamento."
                products={topups}
                href="/marketplace?type=topup"
              />
            )}
            {free.length > 0 && (
              <ProductSection
                title="Produtos gratuitos"
                description="Conteúdos liberados pelos criadores sem custo."
                products={free}
                href="/marketplace?free=1"
              />
            )}
            {newest.length > 0 && (
              <ProductSection
                title="Novidades"
                description="O que acabou de chegar no universo LOOTARA."
                products={newest}
                href="/marketplace?sort=recent"
              />
            )}
            {bestsellers.length > 0 && (
              <ProductSection
                title="Mais vendidos"
                description="Os favoritos da comunidade."
                products={bestsellers}
                href="/marketplace?sort=bestsellers"
              />
            )}
          </>
        )}

        {stores.length > 0 && (
          <section>
            <SectionHeading
              title="Criadores em destaque"
              description="Lojas independentes que movem a comunidade."
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stores.map((store) => (
                <Link
                  key={store.id}
                  to="/store/$slug"
                  params={{ slug: store.slug }}
                  className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40"
                >
                  {store.logo_url ? (
                    <img
                      src={store.logo_url}
                      alt={store.name}
                      className="size-12 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 text-primary">
                      <Store className="size-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-sm font-semibold group-hover:text-primary">
                      {store.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {store.total_sales} vendas · {Number(store.rating).toFixed(1)} ★
                    </p>
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-[radial-gradient(circle_at_15%_20%,rgba(124,255,78,0.16),transparent_45%),radial-gradient(circle_at_85%_80%,rgba(77,141,255,0.18),transparent_50%)] p-8 sm:p-12">
          <div className="relative z-10 mx-auto max-w-2xl text-center">
            <Badge className="border-0 bg-primary/15 text-primary">COMISSÃO FIXA DE 5,00%</Badge>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Transforme o que você cria em receita.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Abra sua loja, publique mods, games autorizados, gift cards ou recursos digitais. A
              LOOTARA cobra apenas 5,00% por venda elegível, sem taxas ocultas, e libera o produto
              automaticamente após o pagamento.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button asChild size="lg">
                <Link to="/seller">Começar a vender</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/marketplace">Explorar marketplace</Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function ProductSection({
  title,
  description,
  products,
  href,
  icon,
}: {
  title: string;
  description: string;
  products: Product[];
  href: string;
  icon?: LucideIcon;
}) {
  const Icon = icon;
  return (
    <section>
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex flex-col items-center">
          <h2 className="flex items-center justify-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            {Icon && <Icon className="size-5 text-primary" />}
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <Link
          to={href}
          className="shrink-0 text-xs font-semibold uppercase tracking-wider text-primary hover:underline"
        >
          Ver tudo
        </Link>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}

function Hero({
  products,
  categories,
}: {
  products: {
    id: string;
    name: string;
    slug: string;
    price_cents: number;
    thumbnail_url: string | null;
    rating: number;
  }[];
  categories: { id: string; name: string; slug: string; icon: string | null }[];
}) {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="absolute inset-0 bg-grid opacity-40" />
      <div className="absolute -left-40 top-0 size-[520px] rounded-full bg-primary/10 blur-[130px]" />
      <div className="absolute -right-32 top-20 size-[460px] rounded-full bg-secondary/15 blur-[130px]" />

      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:py-24 lg:px-8">
        <div className="text-center lg:text-left">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
            <Sparkles className="size-3.5" />
            Marketplace gamer premium
          </div>
          <h1 className="mt-5 font-display text-5xl font-bold leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
            YOUR GAMING
            <br />
            <span className="text-gradient">UNIVERSE.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg lg:mx-0">
            Mods, games, digital items and exclusive content. Everything gamers need in one place —
            com entrega automática e pagamento protegido.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
            <Button asChild size="lg" className="h-11 px-6 text-sm font-semibold">
              <Link to="/marketplace">
                EXPLORE MARKETPLACE
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-11 px-6 text-sm font-semibold">
              <Link to="/seller">START SELLING</Link>
            </Button>
          </div>

          <dl className="mx-auto mt-10 grid max-w-lg grid-cols-3 gap-4 text-center lg:mx-0">
            {[
              { label: "Comissão fixa", value: "5,00%" },
              { label: "Entrega", value: "Automática" },
              { label: "Pagamento", value: "Stripe" },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-border bg-card/60 px-3 py-3 backdrop-blur"
              >
                <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  {item.label}
                </dt>
                <dd className="mt-1 font-display text-sm font-bold">{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative hidden min-h-[380px] lg:block">
          <div className="absolute inset-0 rounded-[2rem] border border-border bg-card/40 backdrop-blur-sm" />
          <div className="absolute left-6 right-6 top-6 flex items-center justify-between rounded-xl border border-border bg-background/70 px-4 py-3 backdrop-blur">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <span className="size-2 animate-pulse rounded-full bg-primary" />
              Live marketplace
            </div>
            <span className="text-xs text-muted-foreground">{products.length} em destaque</span>
          </div>

          <div className="absolute inset-x-6 top-24 space-y-3">
            {products.length > 0 ? (
              products.map((product, index) => (
                <Link
                  key={product.id}
                  to="/product/$slug"
                  params={{ slug: product.slug }}
                  className={`flex items-center gap-3 rounded-xl border border-border bg-background/80 p-3 backdrop-blur transition hover:border-primary/50 ${
                    index === 1 ? "ml-8" : ""
                  }`}
                >
                  <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-surface">
                    {product.thumbnail_url ? (
                      <img src={product.thumbnail_url} alt="" className="size-full object-cover" />
                    ) : (
                      <div className="grid size-full place-items-center text-primary/60">
                        <Gamepad2 className="size-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{product.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Star className="size-3 fill-amber-300 text-amber-300" />
                      {Number(product.rating || 0).toFixed(1)}
                    </p>
                  </div>
                  <span className="shrink-0 font-display text-sm font-bold text-primary">
                    {formatBRL(product.price_cents)}
                  </span>
                </Link>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-primary/30 bg-background/60 p-6 text-center backdrop-blur">
                <Sparkles className="mx-auto size-7 text-primary" />
                <p className="mt-3 font-display text-base font-semibold">Seja o primeiro criador</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Publique seu primeiro produto e apareça aqui na vitrine da LOOTARA.
                </p>
                <Button asChild size="sm" className="mt-4">
                  <Link to="/register">Criar conta</Link>
                </Button>
              </div>
            )}
          </div>

          {categories.length > 0 && (
            <div className="absolute inset-x-6 bottom-6 flex flex-wrap gap-1.5">
              {categories.slice(0, 5).map((category) => (
                <Link
                  key={category.id}
                  to="/marketplace"
                  search={{ category: category.slug }}
                  className="rounded-full border border-border bg-background/70 px-2.5 py-1 text-[10px] font-medium text-muted-foreground backdrop-blur transition hover:border-primary/50 hover:text-foreground"
                >
                  {category.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
