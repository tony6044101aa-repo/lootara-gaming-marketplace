import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { BadgeCheck, PackageOpen, Share2, Star, Store as StoreIcon } from "lucide-react";
import { toast } from "sonner";

import { ProductCard } from "@/components/shared/product-card";
import {
  DbError,
  EmptyState,
  LoadingBlock,
  PageHeader,
  StatCard,
} from "@/components/shared/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fetchStoreBySlug, fetchStoreProducts } from "@/lib/catalog";
import { formatBRL, initials } from "@/lib/format";

export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params }) => {
    try {
      const store = await fetchStoreBySlug(params.slug);
      if (!store) return { store: null, error: null as string | null };
      const products = await fetchStoreProducts(store.seller_id);
      return { store, products, error: null as string | null };
    } catch (error) {
      return {
        store: null,
        products: [],
        error: error instanceof Error ? error.message : "Não foi possível carregar a loja.",
      };
    }
  },
  head: ({ loaderData }) => {
    const store = loaderData?.store;
    return {
      meta: [
        { title: store ? `${store.name} — LOOTARA` : "Loja — LOOTARA" },
        {
          name: "description",
          content:
            store?.description ??
            "Loja de um criador independente na LOOTARA. Mods, games, gift cards e conteúdos digitais com entrega automática.",
        },
        { property: "og:title", content: store ? `${store.name} — LOOTARA` : "Loja — LOOTARA" },
        {
          property: "og:description",
          content: store?.description ?? "Loja de criador independente na LOOTARA.",
        },
        { property: "og:type", content: "website" },
      ],
    };
  },
  component: StorePage,
});

function StorePage() {
  const { store, products, error } = Route.useLoaderData();

  const productsQuery = useQuery({
    queryKey: ["store", "products", store?.seller_id],
    queryFn: () => fetchStoreProducts(store!.seller_id),
    initialData: products,
    enabled: Boolean(store),
    retry: false,
  });

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <DbError error={new Error(error)} />
      </div>
    );
  }

  if (!store) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Loja não encontrada"
          description="Esta loja pode ter sido ocultada, suspensa ou nunca existiu."
          icon={StoreIcon}
          action={{ label: "Explorar marketplace", to: "/marketplace" }}
        />
      </div>
    );
  }

  const list = productsQuery.data ?? [];
  const activeProducts = list.filter((product) => product.status === "active");
  const totalSales = store.total_sales;
  const averageRating =
    activeProducts.length > 0
      ? activeProducts.reduce((total, product) => total + Number(product.rating || 0), 0) /
        activeProducts.length
      : Number(store.rating || 0);
  const cheapest = activeProducts.reduce<number | null>(
    (lowest, product) =>
      lowest === null || product.price_cents < lowest ? product.price_cents : lowest,
    null,
  );

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: store!.name, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Link da loja copiado");
      }
    } catch {
      toast.error("Não foi possível compartilhar a loja.");
    }
  }

  return (
    <div>
      <section className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0">
          {store.banner_url ? (
            <img
              src={store.banner_url}
              alt=""
              className="store-banner-media size-full object-cover opacity-40"
            />
          ) : (
            <div className="animate-pulse-slow size-full bg-[radial-gradient(circle_at_15%_20%,rgba(124,255,78,0.22),transparent_55%),radial-gradient(circle_at_85%_10%,rgba(77,141,255,0.22),transparent_50%),linear-gradient(180deg,rgba(9,11,16,0.2),rgba(9,11,16,0.95))]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 pb-10 pt-16 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center text-center">
            <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-3xl border border-primary/30 bg-surface font-display text-3xl font-bold text-primary shadow-[0_18px_50px_-24px_rgba(124,255,78,0.6)] sm:size-28">
              {store.logo_url ? (
                <img
                  src={store.logo_url}
                  alt={store.name}
                  className="size-full object-cover object-center"
                />
              ) : (
                initials(store.name)
              )}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Badge className="border-0 bg-primary/15 text-primary">
                <BadgeCheck className="mr-1 size-3" /> Criador independente
              </Badge>
              <Badge variant="secondary" className="border-0 bg-background/70 backdrop-blur">
                <Star className="mr-1 size-3 fill-amber-300 text-amber-300" />
                {averageRating.toFixed(1)}
              </Badge>
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              {store.name}
            </h1>
            <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {store.description || "Loja oficial de um criador independente no universo LOOTARA."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={share}>
                <Share2 className="size-4" /> Compartilhar
              </Button>
              <Button asChild>
                <Link to="/marketplace">Explorar marketplace</Link>
              </Button>
            </div>
          </div>

          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <StatCard
              icon={PackageOpen}
              label="Produtos publicados"
              value={activeProducts.length}
              tone="primary"
            />
            <StatCard icon={Star} label="Vendas na loja" value={totalSales} />
            <StatCard
              icon={PackageOpen}
              label="A partir de"
              value={cheapest === null ? "—" : cheapest === 0 ? "Grátis" : formatBRL(cheapest)}
            />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Catálogo da loja"
          title="Produtos"
          description="Todos os itens são entregues automaticamente após a confirmação do pagamento."
        />

        <div className="mt-8">
          {productsQuery.isLoading ? (
            <LoadingBlock label="Carregando produtos da loja..." />
          ) : activeProducts.length === 0 ? (
            <EmptyState
              title="Esta loja ainda não publicou produtos"
              description="Volte em breve ou explore outras lojas e categorias do marketplace."
              icon={StoreIcon}
              action={{ label: "Explorar marketplace", to: "/marketplace" }}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {activeProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
