import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Bell, Download, Heart, PackageCheck, ReceiptText, ShoppingBag, Store } from "lucide-react";
import { toast } from "sonner";

import {
  DbError,
  EmptyState,
  LoadingBlock,
  StatCard,
  StatusBadge,
} from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import {
  fetchMyDownloads,
  fetchMyFavorites,
  fetchMyNotifications,
  fetchMyOrders,
} from "@/lib/catalog";
import { db } from "@/lib/db";
import { formatBRL, formatDate } from "@/lib/format";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/dashboard/")({
  component: DashboardOverview,
});

function DashboardOverview() {
  const { user, isSeller } = useAuth();
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ["dashboard", "orders", user?.id],
    queryFn: () => fetchMyOrders(user!.id),
    enabled: Boolean(user),
    retry: false,
  });
  const downloadsQuery = useQuery({
    queryKey: ["dashboard", "downloads", user?.id],
    queryFn: () => fetchMyDownloads(user!.id),
    enabled: Boolean(user),
    retry: false,
  });
  const favoritesQuery = useQuery({
    queryKey: ["dashboard", "favorites", user?.id],
    queryFn: () => fetchMyFavorites(user!.id),
    enabled: Boolean(user),
    retry: false,
  });
  const notificationsQuery = useQuery({
    queryKey: ["dashboard", "notifications", user?.id],
    queryFn: () => fetchMyNotifications(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  const markAllRead = useMutation({
    mutationFn: async () => {
      if (!user) return;
      const { error } = await db
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id)
        .eq("is_read", false);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "notifications", user?.id] });
      toast.success("Notificações marcadas como lidas");
    },
    onError: (error) => toast.error(friendlyErrorMessage(error)),
  });

  const orders = ordersQuery.data ?? [];
  const downloads = downloadsQuery.data ?? [];
  const favorites = favoritesQuery.data ?? [];
  const notifications = notificationsQuery.data ?? [];

  const paidOrders = orders.filter((order) =>
    ["paid", "processing", "delivered"].includes(order.status),
  );
  const totalSpent = paidOrders.reduce(
    (total: number, order: { total_cents: number }) => total + order.total_cents,
    0,
  );
  const openOrders = orders.filter((order) =>
    ["pending", "paid", "processing"].includes(order.status),
  );
  const unread = notifications.filter((notification) => !notification.is_read);

  const error =
    ordersQuery.error ?? downloadsQuery.error ?? favoritesQuery.error ?? notificationsQuery.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
            Visão geral
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold">Minha conta LOOTARA</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Acompanhe compras, downloads, favoritos e novidades da plataforma.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/marketplace">
              <ShoppingBag className="size-4" /> Explorar
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={isSeller ? "/seller" : "/seller"}>
              <Store className="size-4" /> {isSeller ? "Minha loja" : "Vender"}
            </Link>
          </Button>
        </div>
      </div>

      {error && <DbError error={error} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={ReceiptText}
          label="Pedidos"
          value={orders.length}
          hint={`${paidOrders.length} concluídos`}
        />
        <StatCard
          icon={ShoppingBag}
          label="Total gasto"
          value={formatBRL(totalSpent)}
          hint={`${openOrders.length} em andamento`}
          tone="primary"
        />
        <StatCard
          icon={Download}
          label="Downloads"
          value={downloads.length}
          hint="Disponíveis na biblioteca"
        />
        <StatCard icon={Heart} label="Favoritos" value={favorites.length} hint="Produtos salvos" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold">Pedidos recentes</h2>
            <Link
              to="/dashboard/orders"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Ver todos
            </Link>
          </div>

          {ordersQuery.isLoading ? (
            <div className="mt-4">
              <LoadingBlock label="Carregando pedidos..." />
            </div>
          ) : orders.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="Nenhum pedido ainda"
                description="Quando você comprar um produto digital, o pedido e os downloads aparecerão aqui."
                icon={PackageCheck}
                action={{ label: "Explorar marketplace", to: "/marketplace" }}
              />
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {orders.slice(0, 6).map((order) => (
                <li key={order.id}>
                  <Link
                    to="/checkout/success"
                    search={{ order: order.id }}
                    className="flex items-center justify-between gap-3 py-3 transition hover:opacity-80"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted-foreground">
                        {order.order_number}
                      </p>
                      <p className="line-clamp-3 break-words text-sm font-medium">
                        {order.order_items
                          ?.map((item: { product_name: string }) => item.product_name)
                          .join(", ") || "Pedido"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {formatDate(order.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={order.status} />
                      <span className="text-sm font-semibold">{formatBRL(order.total_cents)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <Bell className="size-4 text-primary" /> Notificações
            </h2>
            {unread.length > 0 && (
              <button
                type="button"
                onClick={() => markAllRead.mutate()}
                className="text-xs text-primary hover:underline"
                disabled={markAllRead.isPending}
              >
                Marcar lidas
              </button>
            )}
          </div>

          {notificationsQuery.isLoading ? (
            <div className="mt-4">
              <LoadingBlock label="Carregando notificações..." />
            </div>
          ) : notifications.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Nenhuma notificação por enquanto.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {notifications.slice(0, 6).map((notification) => (
                <li
                  key={notification.id}
                  className={`rounded-xl border p-3 ${
                    notification.is_read
                      ? "border-border bg-surface/40"
                      : "border-primary/25 bg-primary/5"
                  }`}
                >
                  <p className="text-sm font-medium">{notification.title}</p>
                  {notification.message && (
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {notification.message}
                    </p>
                  )}
                  <p className="mt-1.5 text-[10px] text-muted-foreground">
                    {formatDate(notification.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Downloads recentes</h2>
          <Link
            to="/dashboard/library"
            className="text-xs font-semibold text-primary hover:underline"
          >
            Abrir biblioteca
          </Link>
        </div>
        {downloads.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Seus arquivos liberados aparecerão aqui após a confirmação do pagamento.
          </p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {downloads.slice(0, 4).map((download) => (
              <li
                key={download.id}
                className="flex items-center gap-2 rounded-lg border border-border bg-surface/50 p-3"
              >
                <Download className="size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{download.file_name}</p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {download.products?.name}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
