import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Filter, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { ProductCard } from "@/components/shared/product-card";
import { DbError, EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchCategories, fetchPlatforms, fetchProducts, type ProductQuery } from "@/lib/catalog";
import { maybeAutoSyncLegas } from "@/lib/legas.functions";
import { maybeAutoSyncModrinth } from "@/lib/modrinth.functions";
import { maybeAutoSyncTopix } from "@/lib/topix.functions";
import { cn } from "@/lib/utils";

type SortOption = NonNullable<ProductQuery["sort"]>;

type MarketplaceSearch = {
  type?: string | undefined;
  category?: string | undefined;
  platform?: string | undefined;
  search?: string | undefined;
  sort?: SortOption | undefined;
  free?: boolean | undefined;
};

const TYPES = [
  { value: "", label: "Tudo" },
  { value: "mod", label: "Mods" },
  { value: "game", label: "Games" },
  { value: "gift_card", label: "Gift Cards" },
  { value: "topup", label: "Recargas" },
  { value: "resource", label: "Recursos" },
  { value: "digital", label: "Digitais" },
] as const;

const SORTS: { value: SortOption; label: string }[] = [
  { value: "recent", label: "Mais recentes" },
  { value: "bestsellers", label: "Mais vendidos" },
  { value: "rating", label: "Melhor avaliados" },
  { value: "price_asc", label: "Menor preço" },
  { value: "price_desc", label: "Maior preço" },
];

export const Route = createFileRoute("/marketplace")({
  validateSearch: (search: Record<string, unknown>): MarketplaceSearch => {
    const type = typeof search["type"] === "string" ? search["type"] : undefined;
    const category = typeof search["category"] === "string" ? search["category"] : undefined;
    const platform = typeof search["platform"] === "string" ? search["platform"] : undefined;
    const term = typeof search["search"] === "string" ? search["search"] : undefined;
    const sortValue = typeof search["sort"] === "string" ? search["sort"] : undefined;
    const sort = SORTS.some((option) => option.value === sortValue)
      ? (sortValue as SortOption)
      : undefined;
    const free =
      search["free"] === true || search["free"] === "1" || search["free"] === "true"
        ? true
        : undefined;
    return { type, category, platform, search: term, sort, free };
  },
  head: () => ({
    meta: [
      { title: "Marketplace — LOOTARA" },
      {
        name: "description",
        content:
          "Explore mods, jogos digitais, gift cards, recargas e recursos digitais na LOOTARA.",
      },
      { property: "og:title", content: "Marketplace — LOOTARA" },
      {
        property: "og:description",
        content: "Mods, games, gift cards e recargas com entrega automática.",
      },
    ],
  }),
  component: MarketplacePage,
});

function MarketplacePage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/marketplace" });
  const triggerAutoSync = useServerFn(maybeAutoSyncLegas);
  const triggerModrinthSync = useServerFn(maybeAutoSyncModrinth);
  const triggerTopixSync = useServerFn(maybeAutoSyncTopix);
  const autoSyncTriggered = useRef(false);
  const [term, setTerm] = useState(search.search ?? "");

  useEffect(() => {
    if (autoSyncTriggered.current) return;
    autoSyncTriggered.current = true;
    void triggerAutoSync({ data: undefined }).catch(() => undefined);
    void triggerModrinthSync({ data: undefined }).catch(() => undefined);
    void triggerTopixSync({ data: undefined }).catch(() => undefined);
  }, [triggerAutoSync, triggerModrinthSync, triggerTopixSync]);

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: fetchCategories,
    retry: false,
    staleTime: 300_000,
  });
  const platformsQuery = useQuery({
    queryKey: ["platforms"],
    queryFn: fetchPlatforms,
    retry: false,
    staleTime: 300_000,
  });

  const categories = categoriesQuery.data ?? [];
  const platforms = platformsQuery.data ?? [];
  const categoryId = search.category
    ? categories.find((category) => category.slug === search.category)?.id
    : undefined;

  const productsQuery = useQuery({
    queryKey: ["marketplace", search, categoryId],
    queryFn: () =>
      fetchProducts({
        ...(search.type ? { type: search.type } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(search.platform
          ? { platformId: platforms.find((platform) => platform.slug === search.platform)?.id }
          : {}),
        ...(search.search ? { search: search.search } : {}),
        ...(search.sort ? { sort: search.sort } : {}),
        ...(search.free ? { free: true } : {}),
        limit: 60,
      }),
    retry: false,
  });

  function updateSearch(next: Partial<MarketplaceSearch>) {
    const merged = { ...search, ...next };
    navigate({
      search: {
        ...(merged.type ? { type: merged.type } : {}),
        ...(merged.category ? { category: merged.category } : {}),
        ...(merged.platform ? { platform: merged.platform } : {}),
        ...(merged.search ? { search: merged.search } : {}),
        ...(merged.sort ? { sort: merged.sort } : {}),
        ...(merged.free ? { free: true } : {}),
      },
      replace: true,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateSearch({ search: term.trim() || undefined });
  }

  const activeFilters = Boolean(
    search.type ||
    search.category ||
    search.platform ||
    search.search ||
    search.free ||
    search.sort,
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Marketplace"
        title="Explore o universo LOOTARA"
        description="Produtos digitais reais publicados por criadores independentes. Filtre por tipo, categoria, plataforma e preço."
        actions={
          <Button asChild variant="outline">
            <Link to="/seller">Vender na LOOTARA</Link>
          </Button>
        }
      />

      <div className="mt-6 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <form onSubmit={submit} className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Buscar mods, jogos, gift cards..."
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-24 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
            <Button type="submit" size="sm" className="absolute right-1.5 top-1.5">
              Buscar
            </Button>
          </form>
          <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <Filter className="size-3.5" />
              <select
                value={search.category ?? ""}
                onChange={(event) => updateSearch({ category: event.target.value || undefined })}
                className="max-w-40 bg-transparent text-xs text-foreground outline-none"
              >
                <option value="">Categoria</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <SlidersHorizontal className="size-3.5" />
              <select
                value={search.platform ?? ""}
                onChange={(event) => updateSearch({ platform: event.target.value || undefined })}
                className="max-w-32 bg-transparent text-xs text-foreground outline-none"
              >
                <option value="">Plataforma</option>
                {platforms.map((platform) => (
                  <option key={platform.id} value={platform.slug}>
                    {platform.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <select
                value={search.sort ?? "recent"}
                onChange={(event) => updateSearch({ sort: event.target.value as SortOption })}
                className="bg-transparent text-xs text-foreground outline-none"
              >
                {SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => updateSearch({ free: search.free ? undefined : true })}
              className={cn(
                "rounded-xl border px-3 py-2 text-xs font-medium transition",
                search.free
                  ? "border-primary/60 bg-primary/10 text-primary"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              Grátis
            </button>
            {activeFilters && (
              <button
                type="button"
                onClick={() => {
                  setTerm("");
                  navigate({ search: {}, replace: true });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground transition hover:text-foreground"
              >
                <X className="size-3.5" /> Limpar
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {TYPES.map((type) => (
            <button
              key={type.value || "all"}
              type="button"
              onClick={() => updateSearch({ type: type.value || undefined })}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
                (search.type ?? "") === type.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {type.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8">
        {productsQuery.error && <DbError error={productsQuery.error} />}
        {productsQuery.isLoading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-72 rounded-2xl" />
            ))}
          </div>
        )}
        {!productsQuery.isLoading && !productsQuery.error && (
          <>
            <p className="mb-4 text-xs text-muted-foreground">
              {productsQuery.data?.length ?? 0} produto(s) encontrado(s)
            </p>
            {productsQuery.data && productsQuery.data.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {productsQuery.data.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            ) : (
              <EmptyState
                title="Nenhum produto encontrado"
                description="Tente outro termo, remova filtros ou navegue por todas as categorias. Novos produtos chegam todos os dias."
                action={
                  <Button asChild variant="outline">
                    <Link to="/marketplace">Ver todos os produtos</Link>
                  </Button>
                }
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
