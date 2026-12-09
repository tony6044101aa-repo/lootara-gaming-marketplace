import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Zap,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { RobuxRequirementsNotice } from "@/components/shared/robux-requirements";
import { EmptyState, LoadingBlock, PageHeader, StatusBadge } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { fetchOrderDetail } from "@/lib/catalog";
import { db } from "@/lib/db";
import { friendlyErrorMessage } from "@/lib/errors";
import { formatBpsPercent, PLATFORM_COMMISSION_BPS } from "@/lib/fees";
import { formatBRL } from "@/lib/format";
import { createStripeCheckout, fulfillFreeOrder } from "@/lib/stripe.functions";
import { cn } from "@/lib/utils";

type CheckoutSearch = { order?: string | undefined; cancelled?: boolean | undefined };

export const Route = createFileRoute("/checkout")({
  validateSearch: (search: Record<string, unknown>): CheckoutSearch => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
    cancelled: search["cancelled"] === "1" || search["cancelled"] === true ? true : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Checkout — LOOTARA" },
      {
        name: "description",
        content: "Finalize sua compra com pagamento seguro e entrega automática.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CheckoutPage,
});

type PendingOrder = {
  id: string;
  order_number: string;
  total_cents: number;
  status: string;
  order_items: { id: string; product_name: string; quantity: number; total_cents: number }[];
};

function CheckoutPage() {
  const { order: orderId, cancelled } = Route.useSearch();
  const { user, loading } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const createCheckout = useServerFn(createStripeCheckout);
  const fulfillFree = useServerFn(fulfillFreeOrder);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<PendingOrder | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [server, setServer] = useState("");
  const [region, setRegion] = useState("");
  const [smmLink, setSmmLink] = useState("");
  const [gameFields, setGameFields] = useState<Record<string, Record<string, string>>>({});

  const resumeQuery = useQuery({
    queryKey: ["checkout-order", orderId],
    queryFn: () => fetchOrderDetail(orderId!),
    enabled: Boolean(orderId && user),
    retry: false,
  });

  const cartProductIds = cart.items.map((item) => item.productId);
  const externalGamesQuery = useQuery({
    queryKey: ["checkout-external-games", cartProductIds.join(",")],
    queryFn: async () => {
      const { data, error } = await db
        .from("products")
        .select("id, external_game, external_source, metadata")
        .in("id", cartProductIds);
      if (error) throw new Error(error.message);
      return (data ?? []) as {
        id: string;
        external_game: string | null;
        external_source: string | null;
        metadata: Record<string, unknown> | null;
      }[];
    },
    enabled: cart.hydrated && cartProductIds.length > 0,
    retry: false,
  });
  const hasSmm = (externalGamesQuery.data ?? []).some((row) => row.external_game === "smm");
  const hasTopix = (externalGamesQuery.data ?? []).some((row) => row.external_source === "topix");
  const topixProductIds = new Set(
    (externalGamesQuery.data ?? [])
      .filter((row) => row.external_source === "topix")
      .map((row) => row.id),
  );

  // One entry per game in the cart: the supplier asks different fields per game
  // (player id, server, character name) and gift cards need none.
  const topixGames = new Map<
    string,
    { name: string; fields: string[]; inputs: Record<string, unknown>[] }
  >();
  for (const row of externalGamesQuery.data ?? []) {
    if (row.external_source !== "topix" || !row.external_game || topixGames.has(row.external_game))
      continue;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    topixGames.set(row.external_game, {
      name: typeof meta["gameName"] === "string" ? meta["gameName"] : row.external_game,
      fields: Array.isArray(meta["fields"])
        ? (meta["fields"] as unknown[]).map(String)
        : ["userid"],
      inputs: Array.isArray(meta["inputDefinitions"])
        ? (meta["inputDefinitions"] as Record<string, unknown>[])
        : [],
    });
  }
  const topixGameList = [...topixGames.entries()];

  function topixFieldLabel(game: string, field: string): string {
    const inputs = topixGames.get(game)?.inputs ?? [];
    const definition = inputs.find(
      (input) => String(input["name"] ?? input["field"] ?? input["key"] ?? "") === field,
    );
    const label = definition && typeof definition["label"] === "string" ? definition["label"] : "";
    if (label) return label;
    if (field === "userid") return "ID ou nome de usuário";
    if (field === "serverid") return "Servidor";
    if (field === "charname") return "Nome do personagem";
    return field;
  }

  function topixFieldOptions(game: string, field: string): string[] {
    const inputs = topixGames.get(game)?.inputs ?? [];
    const definition = inputs.find(
      (input) => String(input["name"] ?? input["field"] ?? input["key"] ?? "") === field,
    );
    const values = definition?.["values"] ?? definition?.["options"];
    return Array.isArray(values) ? values.map(String) : [];
  }

  // Supplier top-ups (for example Robux) only need the player ID; the server
  // field stays required only for generic top-ups that actually need one.
  const hasTopup = cart.items.some(
    (item) => item.type === "topup" && !topixProductIds.has(item.productId),
  );
  const displayedOrder =
    pendingOrder ?? (resumeQuery.data as PendingOrder | null | undefined) ?? null;

  async function pay(order: PendingOrder) {
    if (order.status === "delivered") {
      navigate({ to: "/checkout/success", search: { order: order.id } });
      return;
    }
    if (order.total_cents === 0) {
      await fulfillFree({ data: { orderId: order.id } });
      navigate({ to: "/checkout/success", search: { order: order.id } });
      return;
    }
    const result = await createCheckout({
      data: { orderId: order.id, origin: window.location.origin },
    });
    window.location.assign(result.url);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      navigate({ to: "/login", search: { redirect: "/checkout" } });
      return;
    }
    if (cart.items.length === 0) return;
    for (const [game, info] of topixGameList) {
      const missing = info.fields.find((field) => !(gameFields[game]?.[field] ?? "").trim());
      if (missing) {
        setError(`Preencha os dados de ${info.name} para concluir a compra.`);
        return;
      }
    }
    if (hasTopup && (!playerId.trim() || !server.trim())) {
      setError(
        "Informe o ID do jogador e o servidor para concluir a recarga. Nunca pedimos sua senha.",
      );
      return;
    }
    if (hasSmm && !smmLink.trim()) {
      setError("Informe o link do perfil ou da publicação para concluir a compra.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const topupFieldValues = Object.fromEntries(
        topixGameList.map(([game, info]) => [
          game,
          Object.fromEntries(
            info.fields
              .map((field) => [field, (gameFields[game]?.[field] ?? "").trim()] as const)
              .filter(([, value]) => Boolean(value)),
          ),
        ]),
      );

      const { data: createdId, error: orderError } = await db.rpc("create_order", {
        p_items: cart.items.map((item) => ({
          product_id: item.productId,
          quantity: item.quantity,
        })),
        p_metadata: {
          ...(hasTopup
            ? { player_id: playerId.trim(), server: server.trim(), region: region.trim() || null }
            : {}),
          ...(topixGameList.length > 0 ? { topup: topupFieldValues } : {}),
          ...(hasSmm ? { link: smmLink.trim() } : {}),
        },
      });

      if (orderError) throw new Error(orderError.message);
      if (typeof createdId !== "string") throw new Error("O pedido não retornou um identificador.");

      const { data: order, error: fetchError } = await db
        .from("orders")
        .select(
          "id, order_number, total_cents, status, order_items(id, product_name, quantity, total_cents)",
        )
        .eq("id", createdId)
        .maybeSingle();

      if (fetchError) throw new Error(fetchError.message);
      if (!order) throw new Error("Pedido criado, mas não foi possível carregá-lo.");

      const created = order as PendingOrder;
      setPendingOrder(created);
      cart.clear();
      toast.success(`Pedido ${created.order_number} criado`);
      await pay(created);
    } catch (checkoutError) {
      const message =
        checkoutError instanceof Error
          ? checkoutError.message
          : "Não foi possível iniciar o checkout.";
      setError(
        message.includes("product_unavailable")
          ? "Um dos produtos saiu do ar. Remova-o do carrinho e tente novamente."
          : message.includes("insufficient_stock")
            ? "Estoque insuficiente para um dos produtos."
            : friendlyErrorMessage(checkoutError, "Não foi possível iniciar o checkout."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <LoadingBlock label="Carregando checkout..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para finalizar a compra"
          description="Sua conta é necessária para emitir o pedido, liberar downloads e manter o histórico de compras."
          icon={Lock}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/login" search={{ redirect: "/checkout" }}>
                  Entrar
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/register">Criar conta</Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (displayedOrder) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <PageHeader
          eyebrow="Checkout"
          title={`Pedido ${displayedOrder.order_number}`}
          description="Retome o pagamento do pedido pendente. Nada é liberado antes da confirmação do pagamento."
          actions={<StatusBadge status={displayedOrder.status} />}
        />

        {cancelled && (
          <p className="mt-6 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
            O pagamento anterior foi cancelado. Você pode tentar novamente quando quiser.
          </p>
        )}

        <div className="mt-6 rounded-2xl border border-border bg-card p-6">
          <ul className="space-y-3">
            {displayedOrder.order_items?.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0">
                  <span className="line-clamp-1 font-medium">{item.product_name}</span>
                  <span className="text-xs text-muted-foreground">× {item.quantity}</span>
                </span>
                <span className="shrink-0 font-semibold">{formatBRL(item.total_cents)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
            <span className="font-display text-base font-semibold">Total</span>
            <span className="font-display text-2xl font-bold">
              {formatBRL(displayedOrder.total_cents)}
            </span>
          </div>

          <Button
            size="lg"
            className="mt-5 w-full"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              setError(null);
              try {
                await pay(displayedOrder);
              } catch (payError) {
                setError(friendlyErrorMessage(payError, "Não foi possível iniciar o pagamento."));
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CreditCard className="size-4" />
            )}
            {displayedOrder.total_cents === 0 ? "Liberar produto gratuito" : "Pagar agora"}
          </Button>
          {error && <StripeError message={error} />}
          <Button asChild variant="ghost" className="mt-2 w-full">
            <Link to="/dashboard/orders">Ver meus pedidos</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Nada para finalizar"
          description="Seu carrinho está vazio. Adicione produtos antes de abrir o checkout."
          icon={ShoppingBag}
          action={{ label: "Explorar marketplace", to: "/marketplace" }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Checkout"
        title="Finalizar compra"
        description="Revise o pedido. O valor e a comissão são calculados no servidor a partir dos produtos publicados."
      />

      <form onSubmit={submit} className="mt-8 grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-display text-lg font-semibold">Itens do pedido</h2>
            <ul className="mt-4 divide-y divide-border">
              {cart.items.map((item) => (
                <li
                  key={item.productId}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="line-clamp-1 font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatBRL(item.priceCents)} × {item.quantity}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold">
                    {formatBRL(item.priceCents * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {(hasTopup || hasTopix) && (
            <div className="rounded-2xl border border-secondary/30 bg-secondary/5 p-5">
              <h2 className="font-display text-lg font-semibold">Informações da recarga</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Informe apenas o necessário para entregar a recarga. Nunca solicitamos sua senha.
              </p>
              {hasTopup && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs text-muted-foreground">
                      ID do jogador *
                    </span>
                    <input
                      required
                      value={playerId}
                      onChange={(event) => setPlayerId(event.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs text-muted-foreground">Servidor *</span>
                    <input
                      required
                      value={server}
                      onChange={(event) => setServer(event.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-xs text-muted-foreground">
                      Região (opcional)
                    </span>
                    <input
                      value={region}
                      onChange={(event) => setRegion(event.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
                    />
                  </label>
                </div>
              )}

              {topixGameList.map(([game, info]) =>
                info.fields.length === 0 ? null : (
                  <div
                    key={game}
                    className="mt-4 rounded-xl border border-border bg-background/40 p-3"
                  >
                    <p className="text-xs font-semibold">{info.name}</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {info.fields.map((field) => {
                        const options = topixFieldOptions(game, field);
                        const value = gameFields[game]?.[field] ?? "";
                        const update = (next: string) =>
                          setGameFields((current) => ({
                            ...current,
                            [game]: { ...current[game], [field]: next },
                          }));
                        return (
                          <label key={field} className="block">
                            <span className="mb-1 block text-[11px] text-muted-foreground">
                              {topixFieldLabel(game, field)} *
                            </span>
                            {options.length > 0 ? (
                              <select
                                required
                                value={value}
                                onChange={(event) => update(event.target.value)}
                                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
                              >
                                <option value="">Selecione…</option>
                                {options.map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                required
                                value={value}
                                onChange={(event) => update(event.target.value)}
                                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
              {topixGameList.some(
                ([game, info]) => /roblox/i.test(game) || /robux/i.test(info.name),
              ) && <RobuxRequirementsNotice className="mt-3" />}
            </div>
          )}

          {hasSmm && (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="font-display text-lg font-semibold">Destino da entrega</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Informe o link público do perfil ou da publicação. Nunca pedimos sua senha.
              </p>
              <label className="mt-4 block">
                <span className="mb-1 block text-xs text-muted-foreground">Link *</span>
                <input
                  required
                  value={smmLink}
                  onChange={(event) => setSmmLink(event.target.value)}
                  placeholder="https://instagram.com/seuusuario"
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
                />
              </label>
            </div>
          )}

          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-display text-lg font-semibold">Pagamento</h2>
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3">
              <CreditCard className="size-5 text-primary" />
              <div>
                <p className="text-sm font-semibold">Pagamento</p>
                <p className="text-xs text-muted-foreground">
                  Cartão de crédito e outros métodos disponíveis.
                </p>
              </div>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              A confirmação é feita após a aprovação do pagamento. Voltar ao site não libera o
              produto automaticamente.
            </p>
          </div>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-border bg-card p-6">
            <h2 className="font-display text-lg font-semibold">Resumo</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{formatBRL(cart.subtotalCents)}</dd>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <dt>Comissão LOOTARA ({formatBpsPercent(PLATFORM_COMMISSION_BPS)})</dt>
                <dd>incluída</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-3">
                <dt className="font-display text-base font-semibold">Total</dt>
                <dd className="font-display text-2xl font-bold">{formatBRL(cart.subtotalCents)}</dd>
              </div>
            </dl>

            <Button type="submit" size="lg" className="mt-5 w-full" disabled={submitting}>
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Lock className="size-4" />
              )}
              {submitting
                ? "Criando pedido..."
                : cart.subtotalCents === 0
                  ? "Obter gratuitamente"
                  : "Ir para o pagamento"}
            </Button>

            {error && <StripeError message={error} />}

            <ul className="mt-4 space-y-2 text-[11px] text-muted-foreground">
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-3.5 text-primary" /> O número do seu cartão nunca passa
                pela LOOTARA
              </li>
              <li className="flex items-center gap-2">
                <Zap className="size-3.5 text-primary" /> Entrega automática após confirmação
              </li>
            </ul>
          </div>
        </aside>
      </form>
    </div>
  );
}

function StripeError({ message }: { message: string }) {
  const unavailable = message.toLowerCase().includes("pagamentos ainda não estão disponíveis");
  return (
    <p
      className={cn(
        "mt-3 rounded-lg border px-3 py-2 text-xs",
        unavailable
          ? "border-amber-400/30 bg-amber-400/10 text-amber-100"
          : "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      <span className="flex items-center justify-center gap-1.5 text-center">
        <AlertTriangle className="size-3.5 shrink-0" />
        {unavailable
          ? "Pagamentos ainda não estão disponíveis no momento. Tente novamente em instantes."
          : friendlyErrorMessage(new Error(message), "Não foi possível iniciar o pagamento.")}
      </span>
    </p>
  );
}
