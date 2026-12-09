import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, ReceiptText } from "lucide-react";
import { useState } from "react";

import {
  DbError,
  EmptyState,
  LoadingBlock,
  PageHeader,
  StatusBadge,
} from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchMyOrders } from "@/lib/catalog";
import { formatBRL, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/dashboard/orders")({
  component: OrdersPage,
});

const FILTERS = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendentes" },
  { value: "delivered", label: "Entregues" },
  { value: "cancelled", label: "Cancelados" },
] as const;

function OrdersPage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("all");

  const ordersQuery = useQuery({
    queryKey: ["dashboard", "orders", user?.id],
    queryFn: () => fetchMyOrders(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  const orders = (ordersQuery.data ?? []) as {
    id: string;
    order_number: string;
    status: string;
    total_cents: number;
    created_at: string;
    paid_at: string | null;
    delivered_at: string | null;
    order_items?: {
      id: string;
      product_name: string;
      quantity: number;
      total_cents: number;
      delivery_status: string;
    }[];
  }[];

  const filtered = filter === "all" ? orders : orders.filter((order) => order.status === filter);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Histórico"
        title="Meus pedidos"
        description="Acompanhe pagamentos, entregas e acesse os produtos liberados."
        actions={
          <Button asChild variant="outline">
            <Link to="/marketplace">Comprar novamente</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setFilter(option.value)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
              filter === option.value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-surface text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {ordersQuery.error && <DbError error={ordersQuery.error} />}
      {ordersQuery.isLoading && <LoadingBlock label="Carregando pedidos..." />}

      {!ordersQuery.isLoading && !ordersQuery.error && filtered.length === 0 && (
        <EmptyState
          title={filter === "all" ? "Você ainda não fez pedidos" : "Nenhum pedido neste status"}
          description="Os pedidos aparecem aqui assim que você finalizar uma compra na LOOTARA."
          icon={ReceiptText}
          action={{ label: "Explorar marketplace", to: "/marketplace" }}
        />
      )}

      <div className="space-y-4">
        {filtered.map((order) => (
          <article key={order.id} className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-muted-foreground">{order.order_number}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Criado em {formatDateTime(order.created_at)}
                  {order.delivered_at ? ` · entregue em ${formatDateTime(order.delivered_at)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusBadge status={order.status} />
                <span className="font-display text-lg font-bold">
                  {formatBRL(order.total_cents)}
                </span>
              </div>
            </div>

            <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-surface/40 px-4">
              {order.order_items?.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="line-clamp-3 break-words font-medium">{item.product_name}</p>
                    <p className="text-[11px] text-muted-foreground">Quantidade {item.quantity}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <StatusBadge status={item.delivery_status} />
                    <span className="font-semibold">{formatBRL(item.total_cents)}</span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/checkout/success" search={{ order: order.id }}>
                  Detalhes e entrega <ArrowRight className="size-3.5" />
                </Link>
              </Button>
              {order.status === "delivered" && (
                <Button asChild size="sm">
                  <Link to="/dashboard/library">Abrir biblioteca</Link>
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
