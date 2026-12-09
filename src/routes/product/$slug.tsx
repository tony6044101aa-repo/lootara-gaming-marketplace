import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  Download,
  Gamepad2,
  Heart,
  Minus,
  PackageCheck,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Tag,
  Zap,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { ProductCard } from "@/components/shared/product-card";
import { RobuxRequirementsNotice } from "@/components/shared/robux-requirements";
import { DbError, EmptyState, LoadingBlock, StatusBadge } from "@/components/shared/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { fetchProductBySlug, fetchProducts, fetchReviews } from "@/lib/catalog";
import { getCategoryImageUrl } from "@/lib/category-images";
import { db, type Product } from "@/lib/db";
import { discountPercent, formatBRL, formatDate, initials } from "@/lib/format";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/product/$slug")({
  loader: async ({ params }) => {
    try {
      const product = await fetchProductBySlug(params.slug);
      return { product, error: null as string | null };
    } catch (error) {
      return {
        product: null,
        error: error instanceof Error ? error.message : "Falha ao carregar o produto.",
      };
    }
  },
  head: ({ loaderData }) => {
    const product = loaderData?.product;
    return {
      meta: [
        { title: product ? `${product.name} — LOOTARA` : "Produto — LOOTARA" },
        {
          name: "description",
          content:
            product?.short_description ??
            "Compre conteúdos digitais com entrega automática e pagamento protegido na LOOTARA.",
        },
        {
          property: "og:title",
          content: product ? `${product.name} — LOOTARA` : "Produto — LOOTARA",
        },
        {
          property: "og:description",
          content: product?.short_description ?? "Marketplace gamer premium da LOOTARA.",
        },
        { property: "og:type", content: "product" },
      ],
    };
  },
  component: ProductPage,
});

const TYPE_LABEL: Record<string, string> = {
  mod: "Mod",
  game: "Game",
  gift_card: "Gift Card",
  topup: "Recarga",
  digital: "Digital",
  resource: "Recurso",
};

function ProductPage() {
  const { product, error } = Route.useLoaderData();
  const { user } = useAuth();
  const { add } = useCart();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [quantity, setQuantity] = useState(1);
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const categoryImageUrl = product ? getCategoryImageUrl(product.product_categories?.slug) : null;
  const mainImageSrc =
    product?.thumbnail_url && failedImageSrc !== product.thumbnail_url
      ? product.thumbnail_url
      : categoryImageUrl && failedImageSrc !== categoryImageUrl
        ? categoryImageUrl
        : null;

  const reviewsQuery = useQuery({
    queryKey: ["reviews", product?.id],
    queryFn: () => fetchReviews(product!.id),
    enabled: Boolean(product?.id),
    retry: false,
  });

  const relatedQuery = useQuery({
    queryKey: ["related", product?.category_id, product?.id],
    queryFn: () => fetchProducts({ categoryId: product?.category_id ?? undefined, limit: 5 }),
    enabled: Boolean(product?.id && product?.category_id),
    retry: false,
  });

  const favoriteQuery = useQuery({
    queryKey: ["favorite", product?.id, user?.id],
    queryFn: async () => {
      const { data, error: favoriteError } = await db
        .from("favorites")
        .select("product_id")
        .eq("product_id", product!.id)
        .eq("user_id", user!.id)
        .maybeSingle();
      if (favoriteError) throw new Error(favoriteError.message);
      return Boolean(data);
    },
    enabled: Boolean(user && product?.id),
    retry: false,
  });

  const toggleFavorite = useMutation({
    mutationFn: async () => {
      if (!user || !product) throw new Error("Entre na sua conta para favoritar.");
      if (favoriteQuery.data) {
        const { error: deleteError } = await db
          .from("favorites")
          .delete()
          .eq("product_id", product.id)
          .eq("user_id", user.id);
        if (deleteError) throw new Error(deleteError.message);
      } else {
        const { error: insertError } = await db
          .from("favorites")
          .insert({ product_id: product.id, user_id: user.id });
        if (insertError) throw new Error(insertError.message);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["favorite", product?.id, user?.id] });
      void queryClient.invalidateQueries({ queryKey: ["favorites", user?.id] });
      toast.success(favoriteQuery.data ? "Removido dos favoritos" : "Adicionado aos favoritos");
    },
    onError: (mutationError) => toast.error(friendlyErrorMessage(mutationError)),
  });

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        {error ? (
          <DbError error={new Error(error)} />
        ) : (
          <EmptyState
            title="Produto não encontrado"
            description="Este produto pode ter sido removido, arquivado ou nunca existiu."
            action={{ label: "Voltar ao marketplace", to: "/marketplace" }}
          />
        )}
      </div>
    );
  }

  const isFree = product.price_cents === 0;
  const deliveryMode = product.delivery_mode ?? "automatic";
  const deliveryHint =
    deliveryMode === "manual"
      ? "Pagamento seguro. Entrega realizada pelo vendedor após a compra."
      : deliveryMode === "semi"
        ? "Pagamento seguro. Liberação após o vendedor confirmar o envio."
        : "Pagamento seguro. Liberação automática após a confirmação.";
  const discount = discountPercent(product.price_cents, product.compare_at_cents);
  const gallery = Array.isArray(product.gallery) ? product.gallery.filter(Boolean) : [];
  const requirements =
    product.requirements && typeof product.requirements === "object"
      ? Object.entries(product.requirements as Record<string, unknown>).filter(([, value]) =>
          Boolean(value),
        )
      : [];

  function handleAdd(buyNow = false) {
    add(
      {
        productId: product!.id,
        slug: product!.slug,
        name: product!.name,
        priceCents: product!.price_cents,
        thumbnailUrl: product!.thumbnail_url,
        type: product!.type,
      },
      quantity,
    );
    toast.success("Adicionado ao carrinho", { description: `${product!.name} × ${quantity}` });
    if (buyNow) navigate({ to: "/cart" });
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <nav className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Início
        </Link>
        <span>/</span>
        <Link to="/marketplace" className="hover:text-foreground">
          Marketplace
        </Link>
        {product.product_categories && (
          <>
            <span>/</span>
            <Link
              to="/marketplace"
              search={{ category: product.product_categories.slug }}
              className="hover:text-foreground"
            >
              {product.product_categories.name}
            </Link>
          </>
        )}
        <span>/</span>
        <span className="min-w-0 max-w-full truncate text-foreground">{product.name}</span>
      </nav>

      <div className="grid min-w-0 gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="min-w-0">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-3xl border border-border bg-surface">
            {mainImageSrc ? (
              <img
                src={mainImageSrc}
                alt=""
                onError={() => setFailedImageSrc(mainImageSrc)}
                className="size-full object-cover"
              />
            ) : (
              <div className="grid size-full place-items-center bg-[radial-gradient(circle_at_50%_20%,rgba(124,255,78,0.2),transparent_60%),radial-gradient(circle_at_80%_80%,rgba(77,141,255,0.2),transparent_55%)]">
                <Gamepad2 className="size-20 text-primary/50" />
              </div>
            )}
            <div className="absolute left-4 top-4 flex flex-wrap gap-2">
              <Badge variant="secondary" className="border-0 bg-background/85 backdrop-blur">
                {TYPE_LABEL[product.type] ?? product.type}
              </Badge>
              {discount !== null && (
                <Badge className="border-0 bg-primary text-primary-foreground">-{discount}%</Badge>
              )}
            </div>
          </div>

          {gallery.length > 0 && (
            <div className="mt-3 grid w-full grid-cols-4 gap-3">
              {gallery.slice(0, 4).map((image) => (
                <img
                  key={image}
                  src={image}
                  alt=""
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                  className="aspect-video w-full min-w-0 rounded-xl border border-border object-cover"
                  loading="lazy"
                />
              ))}
            </div>
          )}

          <div className="mt-8 min-w-0 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold">Sobre este produto</h2>
            <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
              {product.description ||
                product.short_description ||
                "O criador ainda não adicionou uma descrição."}
            </p>

            <dl className="mt-6 grid min-w-0 gap-3 sm:grid-cols-2">
              <DetailRow label="Jogo/Categoria" value={product.product_categories?.name ?? "—"} />
              <DetailRow label="Plataforma" value={product.game_platforms?.name ?? "—"} />
              <DetailRow label="Versão" value={product.version ?? "—"} />
              <DetailRow
                label="Desenvolvedor"
                value={product.seller_stores?.name ?? "Criador independente"}
              />
              {product.stock_quantity !== null && (
                <DetailRow
                  label="Estoque digital"
                  value={
                    product.stock_quantity > 0 ? `${product.stock_quantity} unidade(s)` : "Esgotado"
                  }
                />
              )}
            </dl>

            {requirements.length > 0 && (
              <div className="mt-6">
                <h3 className="text-sm font-semibold">Requisitos</h3>
                <ul className="mt-2 grid gap-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                  {requirements.map(([key, value]) => (
                    <li key={key} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <span>
                        <span className="capitalize text-foreground">
                          {key.replace(/_/g, " ")}:
                        </span>{" "}
                        {String(value)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(product.tags) && product.tags.length > 0 && (
              <div className="mt-6 flex flex-wrap gap-1.5">
                {product.tags.map((tag) => (
                  <Link
                    key={tag}
                    to="/marketplace"
                    search={{ search: tag }}
                    className="inline-flex max-w-full items-center gap-1 break-words rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  >
                    <Tag className="size-3" />
                    {tag}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="min-w-0 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
              {TYPE_LABEL[product.type] ?? "Produto digital"}
            </p>
            <h1 className="mt-2 break-words font-display text-2xl font-bold leading-tight">
              {product.name}
            </h1>
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {product.short_description}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Star className="size-3.5 fill-current" />
                {Number(product.rating || 0).toFixed(1)}
              </span>
              <span>·</span>
              <span>{product.review_count} avaliações</span>
              <span>·</span>
              <span>{product.sales_count} vendas</span>
            </div>

            <div className="mt-6 min-w-0 rounded-xl border border-border bg-surface p-4">
              {discount !== null && product.compare_at_cents !== null && (
                <p className="text-xs text-muted-foreground line-through">
                  {formatBRL(product.compare_at_cents)}
                </p>
              )}
              <p className="break-words font-display text-3xl font-bold">
                {isFree ? "Grátis" : formatBRL(product.price_cents)}
              </p>
              <p className="mt-1 break-words text-[11px] text-muted-foreground">
                {isFree ? "Download liberado após o pedido." : deliveryHint}
              </p>
            </div>

            {product.type === "topup" && (
              <p className="mt-3 rounded-lg border border-secondary/30 bg-secondary/5 px-3 py-2 text-[11px] text-secondary">
                Recarga: após o pagamento, o pedido entra na fila de processamento. Nunca pedimos
                sua senha.
              </p>
            )}

            {product.external_source === "topix" &&
              (/roblox/i.test(product.external_game ?? "") || /robux/i.test(product.name)) && (
                <RobuxRequirementsNotice className="mt-3" />
              )}

            <div className="mt-4 flex flex-col items-stretch gap-2 min-[480px]:flex-row min-[480px]:items-center">
              <div className="mx-auto flex shrink-0 items-center rounded-xl border border-border min-[480px]:mx-0">
                <button
                  type="button"
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  className="grid size-10 place-items-center text-muted-foreground hover:text-foreground"
                  aria-label="Diminuir quantidade"
                >
                  <Minus className="size-4" />
                </button>
                <span className="w-10 text-center text-sm font-semibold">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((value) => Math.min(99, value + 1))}
                  className="grid size-10 place-items-center text-muted-foreground hover:text-foreground"
                  aria-label="Aumentar quantidade"
                >
                  <Plus className="size-4" />
                </button>
              </div>
              <Button
                className="w-full min-w-0 flex-1 px-4 min-[480px]:w-auto"
                size="lg"
                onClick={() => handleAdd(false)}
              >
                <ShoppingCart className="size-4" />
                Adicionar ao carrinho
              </Button>
            </div>
            <Button
              className="mt-2 w-full min-w-0"
              size="lg"
              variant="secondary"
              onClick={() => handleAdd(true)}
            >
              Comprar agora <ArrowRight className="size-4" />
            </Button>
            <Button
              className="mt-2 w-full min-w-0"
              variant="outline"
              onClick={() => {
                if (!user) {
                  navigate({ to: "/login", search: { redirect: `/product/${product.slug}` } });
                  return;
                }
                toggleFavorite.mutate();
              }}
              disabled={toggleFavorite.isPending}
            >
              <Heart
                className={favoriteQuery.data ? "size-4 fill-primary text-primary" : "size-4"}
              />
              {favoriteQuery.data ? "Remover dos favoritos" : "Favoritar"}
            </Button>

            <ul className="mt-5 min-w-0 space-y-2 text-xs text-muted-foreground">
              <li className="flex min-w-0 items-center gap-2">
                <Zap className="size-3.5 shrink-0 text-primary" />{" "}
                {deliveryMode === "manual"
                  ? "Entrega realizada pelo vendedor após a compra"
                  : deliveryMode === "semi"
                    ? "Liberação após o vendedor confirmar o envio"
                    : "Liberação automática após confirmação do pagamento"}
              </li>
              <li className="flex min-w-0 items-center gap-2">
                <ShieldCheck className="size-3.5 shrink-0 text-primary" /> Compra protegida
              </li>
              <li className="flex min-w-0 items-center gap-2">
                <Download className="size-3.5 shrink-0 text-primary" /> Downloads disponíveis na sua
                biblioteca
              </li>
            </ul>
          </div>

          <div className="mt-4 min-w-0 rounded-2xl border border-border bg-card p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Vendido por
            </p>
            <div className="mt-3 flex items-center gap-3">
              {product.seller_stores?.logo_url ? (
                <img
                  src={product.seller_stores.logo_url}
                  alt={product.seller_stores.name}
                  className="size-11 shrink-0 rounded-xl object-cover object-center"
                />
              ) : (
                <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 font-display text-sm font-bold text-primary">
                  {initials(product.seller_stores?.name ?? "LOOTARA")}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {product.seller_stores?.name ?? "Criador independente"}
                </p>
                <p className="text-xs text-muted-foreground">Loja verificada na LOOTARA</p>
              </div>
              <Store className="size-4 text-muted-foreground" />
            </div>
            {product.seller_stores && (
              <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                <Link to="/store/$slug" params={{ slug: product.seller_stores.slug }}>
                  Visitar loja
                </Link>
              </Button>
            )}
          </div>
        </aside>
      </div>

      <section className="mt-14 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">Avaliações da comunidade</h2>
          <span className="text-xs text-muted-foreground">
            {reviewsQuery.data?.length ?? 0} avaliação(ões)
          </span>
        </div>

        <div className="mt-5 grid min-w-0 gap-6 lg:grid-cols-[0.85fr_1.15fr]">
          <ReviewForm product={product} />

          <div className="min-w-0 space-y-3">
            {reviewsQuery.isLoading && <LoadingBlock label="Carregando avaliações..." />}
            {reviewsQuery.data && reviewsQuery.data.length === 0 && (
              <EmptyState
                title="Nenhuma avaliação ainda"
                description="Seja o primeiro a avaliar este produto depois de comprá-lo."
                icon={Star}
              />
            )}
            {reviewsQuery.data?.map((review) => (
              <article
                key={review.id}
                className="min-w-0 rounded-2xl border border-border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-xs font-bold">
                      {initials(
                        review.public_profiles?.display_name ??
                          review.public_profiles?.username ??
                          "L",
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {review.public_profiles?.display_name ??
                          review.public_profiles?.username ??
                          "Jogador"}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatDate(review.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 text-amber-300">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Star
                        key={index}
                        className={`size-3.5 ${index < review.rating ? "fill-current" : "text-muted-foreground"}`}
                      />
                    ))}
                  </div>
                </div>
                {review.title && (
                  <p className="mt-3 break-words text-sm font-semibold">{review.title}</p>
                )}
                {review.comment && (
                  <p className="mt-1 break-words text-sm text-muted-foreground">{review.comment}</p>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {relatedQuery.data && relatedQuery.data.length > 0 && (
        <section className="mt-14 min-w-0">
          <h2 className="font-display text-xl font-bold">Você também pode gostar</h2>
          <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {relatedQuery.data
              .filter((item) => item.id !== product.id)
              .slice(0, 4)
              .map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
          </div>
        </section>
      )}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface/60 px-3 py-2">
      <dt className="min-w-0 text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-xs font-medium">{value}</dd>
    </div>
  );
}

function ReviewForm({ product }: { product: Product }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [title, setTitle] = useState("");

  const mutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Entre na sua conta para avaliar.");
      const { error } = await db.from("reviews").insert({
        product_id: product.id,
        user_id: user.id,
        rating,
        title: title.trim() || null,
        comment: comment.trim() || null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Avaliação publicada");
      setComment("");
      setTitle("");
      void queryClient.invalidateQueries({ queryKey: ["reviews", product.id] });
    },
    onError: (error) => toast.error(friendlyErrorMessage(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate();
  }

  if (!user) {
    return (
      <div className="min-w-0 rounded-2xl border border-dashed border-border bg-surface/40 p-6">
        <h3 className="font-display text-base font-semibold">Avalie este produto</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Entre na sua conta para publicar uma avaliação verificada.
        </p>
        <Button asChild className="mt-4">
          <Link to="/login" search={{ redirect: `/product/${product.slug}` }}>
            Entrar para avaliar
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="min-w-0 rounded-2xl border border-border bg-card p-5">
      <h3 className="font-display text-base font-semibold">Avalie este produto</h3>
      <div className="mt-3 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setRating(value)}
            className="p-0.5"
            aria-label={`${value} estrela(s)`}
          >
            <Star
              className={`size-5 ${value <= rating ? "fill-amber-300 text-amber-300" : "text-muted-foreground"}`}
            />
          </button>
        ))}
      </div>
      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={120}
        placeholder="Título da avaliação (opcional)"
        className="mt-3 h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
      />
      <textarea
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        rows={4}
        maxLength={1000}
        placeholder="Conte como foi sua experiência..."
        className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/60"
      />
      <Button type="submit" className="mt-3 w-full" disabled={mutation.isPending}>
        {mutation.isPending ? "Publicando..." : "Publicar avaliação"}
      </Button>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Uma avaliação por produto. Você pode editar ou excluir a sua depois.
      </p>
    </form>
  );
}
