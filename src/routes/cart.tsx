import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Gamepad2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Zap,
} from "lucide-react";

import { EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { feeCentsFor, formatBpsPercent, PLATFORM_COMMISSION_BPS } from "@/lib/fees";
import { formatBRL } from "@/lib/format";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "Carrinho — LOOTARA" },
      {
        name: "description",
        content: "Revise os produtos digitais do seu carrinho antes de finalizar a compra.",
      },
    ],
  }),
  component: CartPage,
});

function CartPage() {
  const { items, subtotalCents, setQuantity, remove, clear, hydrated, count } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const commissionEstimate = feeCentsFor(subtotalCents, PLATFORM_COMMISSION_BPS);

  function goToCheckout() {
    if (!user) {
      navigate({ to: "/login", search: { redirect: "/checkout" } });
      return;
    }
    navigate({ to: "/checkout" });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Carrinho"
        title="Seu carrinho"
        description="Produtos digitais com entrega automática após a confirmação do pagamento."
        actions={
          <Button asChild variant="outline">
            <Link to="/marketplace">Continuar comprando</Link>
          </Button>
        }
      />

      {!hydrated ? (
        <div className="mt-8 h-64 animate-pulse rounded-2xl border border-border bg-card" />
      ) : items.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="Seu carrinho está vazio"
            description="Explore mods, jogos digitais, gift cards e recargas publicados por criadores independentes."
            icon={ShoppingBag}
            action={{ label: "Explorar marketplace", to: "/marketplace" }}
          />
        </div>
      ) : (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
          <div className="space-y-3">
            {items.map((item) => (
              <article
                key={item.productId}
                className="flex gap-4 rounded-2xl border border-border bg-card p-4"
              >
                <Link
                  to="/product/$slug"
                  params={{ slug: item.slug }}
                  className="size-20 shrink-0 overflow-hidden rounded-xl bg-surface sm:size-24"
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.name}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-primary/50">
                      <Gamepad2 className="size-7" />
                    </div>
                  )}
                </Link>

                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to="/product/$slug"
                        params={{ slug: item.slug }}
                        className="line-clamp-2 font-display text-sm font-semibold hover:text-primary"
                      >
                        {item.name}
                      </Link>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Produto digital · entrega automática
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(item.productId)}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Remover ${item.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-3">
                    <div className="flex items-center rounded-lg border border-border">
                      <button
                        type="button"
                        onClick={() => setQuantity(item.productId, item.quantity - 1)}
                        className="grid size-8 place-items-center text-muted-foreground hover:text-foreground"
                        aria-label="Diminuir"
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-semibold">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity(item.productId, item.quantity + 1)}
                        className="grid size-8 place-items-center text-muted-foreground hover:text-foreground"
                        aria-label="Aumentar"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-base font-bold">
                        {item.priceCents === 0
                          ? "Grátis"
                          : formatBRL(item.priceCents * item.quantity)}
                      </p>
                      {item.quantity > 1 && (
                        <p className="text-[11px] text-muted-foreground">
                          {formatBRL(item.priceCents)} cada
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            ))}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={clear}
                className="text-xs text-muted-foreground underline-offset-4 hover:text-destructive hover:underline"
              >
                Limpar carrinho
              </button>
            </div>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="font-display text-lg font-semibold">Resumo do pedido</h2>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Itens ({count})</dt>
                  <dd>{formatBRL(subtotalCents)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Entrega</dt>
                  <dd className="text-primary">Automática</dd>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <dt>Comissão da plataforma ({formatBpsPercent(PLATFORM_COMMISSION_BPS)})</dt>
                  <dd>incluída no preço</dd>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <dt className="font-display text-base font-semibold">Total</dt>
                  <dd className="font-display text-xl font-bold">{formatBRL(subtotalCents)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-[11px] text-muted-foreground">
                A LOOTARA retém {formatBRL(commissionEstimate)} de comissão; o vendedor recebe o
                restante.
              </p>

              <Button size="lg" className="mt-5 w-full" onClick={goToCheckout}>
                Finalizar compra <ArrowRight className="size-4" />
              </Button>

              <ul className="mt-4 space-y-2 text-[11px] text-muted-foreground">
                <li className="flex items-center gap-2">
                  <ShieldCheck className="size-3.5 text-primary" /> Pagamento processado pelo Stripe
                </li>
                <li className="flex items-center gap-2">
                  <Zap className="size-3.5 text-primary" /> Liberação assim que o pagamento for
                  confirmado
                </li>
              </ul>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
