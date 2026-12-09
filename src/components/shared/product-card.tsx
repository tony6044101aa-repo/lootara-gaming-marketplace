import { Link } from "@tanstack/react-router";
import { Gamepad2, Plus, ShoppingCart, Star } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import type { Product } from "@/lib/db";
import { useCart } from "@/lib/cart";
import { getCategoryImageUrl } from "@/lib/category-images";
import { discountPercent, formatBRL } from "@/lib/format";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = {
  mod: "Mod",
  game: "Game",
  gift_card: "Gift Card",
  topup: "Recarga",
  digital: "Digital",
  resource: "Recurso",
};

export function ProductCard({ product, className }: { product: Product; className?: string }) {
  const { add } = useCart();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const categoryImageUrl = getCategoryImageUrl(product.product_categories?.slug);
  const imageSrc =
    product.thumbnail_url && failedSrc !== product.thumbnail_url
      ? product.thumbnail_url
      : categoryImageUrl && failedSrc !== categoryImageUrl
        ? categoryImageUrl
        : null;
  const discount = discountPercent(product.price_cents, product.compare_at_cents);
  const isFree = product.price_cents === 0;

  function handleAdd() {
    add({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      priceCents: product.price_cents,
      thumbnailUrl: product.thumbnail_url,
      type: product.type,
    });
    toast.success("Adicionado ao carrinho", { description: product.name });
  }

  return (
    <article
      className={cn(
        "group relative flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_20px_60px_-24px_rgba(124,255,78,0.35)]",
        className,
      )}
    >
      <Link
        to="/product/$slug"
        params={{ slug: product.slug }}
        className="relative block aspect-[16/10] overflow-hidden bg-surface"
      >
        {imageSrc ? (
          <img
            src={imageSrc}
            alt=""
            loading="lazy"
            onError={() => setFailedSrc(imageSrc)}
            className="size-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="grid size-full place-items-center bg-[radial-gradient(circle_at_50%_20%,rgba(124,255,78,0.18),transparent_60%),radial-gradient(circle_at_80%_80%,rgba(77,141,255,0.16),transparent_55%)]">
            <Gamepad2 className="size-12 text-primary/50 transition group-hover:scale-110" />
          </div>
        )}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <Badge
            variant="secondary"
            className="border-0 bg-background/80 text-[10px] uppercase tracking-wide backdrop-blur"
          >
            {TYPE_LABEL[product.type] ?? product.type}
          </Badge>
          {discount !== null && (
            <Badge className="border-0 bg-primary text-[10px] font-bold text-primary-foreground">
              -{discount}%
            </Badge>
          )}
          {isFree && (
            <Badge className="border-0 bg-secondary text-[10px] font-bold text-secondary-foreground">
              GRÁTIS
            </Badge>
          )}
        </div>
      </Link>

      <div className="flex min-w-0 flex-1 flex-col items-center p-4 text-center">
        <div className="flex w-full min-w-0 flex-col items-center gap-2">
          <Link
            to="/product/$slug"
            params={{ slug: product.slug }}
            className="line-clamp-2 text-center font-display text-sm font-semibold leading-snug transition-colors hover:text-primary"
          >
            {product.name}
          </Link>
        </div>

        <p className="mt-1 max-w-full break-words text-center text-[11px] text-muted-foreground">
          {product.seller_stores?.name ?? product.game_platforms?.name ?? "LOOTARA"}
        </p>

        <div className="mt-2 flex items-center justify-center gap-2 text-center text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-0.5 text-amber-300">
            <Star className="size-3 fill-current" />
            {Number(product.rating || 0).toFixed(1)}
          </span>
          <span>·</span>
          <span>{product.sales_count} vendas</span>
        </div>

        <div className="mt-auto flex flex-col items-center gap-3 pt-4 text-center">
          <div className="flex flex-col items-center">
            {discount !== null && product.compare_at_cents !== null && (
              <p className="text-[11px] text-muted-foreground line-through">
                {formatBRL(product.compare_at_cents)}
              </p>
            )}
            <p className="font-display text-lg font-bold text-foreground">
              {isFree ? "Grátis" : formatBRL(product.price_cents)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleAdd}
            className="grid size-10 place-items-center rounded-xl border border-border bg-surface text-muted-foreground transition hover:border-primary/60 hover:bg-primary hover:text-primary-foreground"
            aria-label={`Adicionar ${product.name} ao carrinho`}
          >
            {isFree ? <Plus className="size-4" /> : <ShoppingCart className="size-4" />}
          </button>
        </div>
      </div>
    </article>
  );
}
