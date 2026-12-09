import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Clock, Copy, Download, KeyRound, Loader2, PackageCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, LoadingBlock, StatusBadge } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchMyDownloads, fetchOrderDetail } from "@/lib/catalog";
import { createDownloadUrl } from "@/lib/downloads.functions";
import { formatBRL, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { friendlyErrorMessage } from "@/lib/errors";

type SuccessSearch = { order?: string | undefined };

export const Route = createFileRoute("/checkout/success")({
  validateSearch: (search: Record<string, unknown>): SuccessSearch => ({
    order: typeof search["order"] === "string" ? search["order"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Pedido confirmado — LOOTARA" },
      {
        name: "description",
        content: "Acompanhe a confirmação e a entrega automática do seu pedido.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CheckoutSuccessPage,
});

function CheckoutSuccessPage() {
  const { order: orderId } = Route.useSearch();
  const { user, loading } = useAuth();
  const getDownloadUrl = useServerFn(createDownloadUrl);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const orderQuery = useQuery({
    queryKey: ["order-success", orderId],
    queryFn: () => fetchOrderDetail(orderId!),
    enabled: Boolean(orderId && user),
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data as { status?: string } | null | undefined;
      return data && ["pending", "paid", "processing"].includes(data.status ?? "") ? 2500 : false;
    },
  });

  const downloadsQuery = useQuery({
    queryKey: ["order-success-downloads", user?.id, orderId],
    queryFn: () => fetchMyDownloads(user!.id),
    enabled: Boolean(
      user &&
      orderId &&
      (orderQuery.data as { status?: string } | null | undefined)?.status === "delivered",
    ),
    retry: false,
  });

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <LoadingBlock />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para ver seu pedido"
          description="Use a mesma conta que fez a compra para acompanhar a entrega."
          action={{ label: "Entrar", to: "/login" }}
        />
      </div>
    );
  }

  if (!orderId) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Pedido não informado"
          description="Abra o pedido pelo seu painel para acompanhar o status e baixar os produtos."
          action={{ label: "Meus pedidos", to: "/dashboard/orders" }}
        />
      </div>
    );
  }

  const order = orderQuery.data as
    | {
        id: string;
        order_number: string;
        status: string;
        total_cents: number;
        created_at: string;
        paid_at: string | null;
        delivered_at: string | null;
        order_items: {
          id: string;
          product_name: string;
          quantity: number;
          total_cents: number;
          delivery_status: string;
          digital_keys?: { id: string; key_value: string }[];
        }[];
      }
    | null
    | undefined;

  if (orderQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <LoadingBlock label="Carregando seu pedido..." />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Pedido não encontrado"
          description="O pedido pode pertencer a outra conta ou não existir."
          action={{ label: "Ver meus pedidos", to: "/dashboard/orders" }}
        />
      </div>
    );
  }

  const delivered = order.status === "delivered";
  const waiting = ["pending", "paid", "processing"].includes(order.status);
  const awaitingSeller = (order.order_items ?? []).some(
    (item) => item.delivery_status === "awaiting_seller",
  );
  const waitingTooLong = waiting && Date.now() - new Date(order.created_at).getTime() > 120_000;
  const orderItemIds = new Set((order.order_items ?? []).map((item) => item.id));
  const downloadsForOrder = (
    (downloadsQuery.data ?? []) as {
      id: string;
      order_item_id: string | null;
      file_name: string;
      expires_at: string | null;
    }[]
  ).filter((download) => download.order_item_id && orderItemIds.has(download.order_item_id));

  async function handleDownload(downloadId: string) {
    setDownloadingId(downloadId);
    try {
      const result = await getDownloadUrl({ data: { downloadId } });
      window.location.assign(result.url);
    } catch (error) {
      toast.error(friendlyErrorMessage(error, "Não foi possível gerar o download."));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div
        className={cn(
          "rounded-3xl border p-8 text-center",
          delivered ? "border-primary/30 bg-primary/5" : "border-border bg-card",
        )}
      >
        <span
          className={cn(
            "mx-auto grid size-16 place-items-center rounded-2xl",
            delivered ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
          )}
        >
          {delivered ? (
            <CheckCircle2 className="size-8" />
          ) : (
            <Loader2 className="size-8 animate-spin" />
          )}
        </span>
        <h1 className="mt-5 font-display text-2xl font-bold sm:text-3xl">
          {delivered
            ? "Pedido entregue!"
            : waiting
              ? awaitingSeller
                ? "Pagamento confirmado — aguardando o vendedor"
                : "Aguardando confirmação do pagamento"
              : "Pedido atualizado"}
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          {delivered
            ? "Pagamento confirmado e produto liberado. Seu acesso já está disponível abaixo e na biblioteca."
            : awaitingSeller
              ? "Seu pagamento já foi confirmado. Assim que o vendedor liberar a entrega, o produto aparece aqui e na sua biblioteca."
              : "Estamos aguardando a confirmação do pagamento. Esta página atualiza sozinha assim que ele for concluído."}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono">{order.order_number}</span>
          <span>·</span>
          <StatusBadge status={order.status} />
          <span>·</span>
          <span>{formatDateTime(order.created_at)}</span>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Itens</h2>
          <span className="font-display text-xl font-bold">{formatBRL(order.total_cents)}</span>
        </div>

        <ul className="mt-4 space-y-4">
          {order.order_items?.map((item) => (
            <li key={item.id} className="rounded-xl border border-border bg-surface/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">{item.product_name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatBRL(item.total_cents)} · quantidade {item.quantity}
                  </p>
                </div>
                <StatusBadge status={item.delivery_status} />
              </div>

              {item.digital_keys && item.digital_keys.length > 0 && (
                <div className="mt-3 space-y-2">
                  {item.digital_keys.map((key) => (
                    <div
                      key={key.id}
                      className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2"
                    >
                      <KeyRound className="size-4 shrink-0 text-primary" />
                      <code className="min-w-0 flex-1 truncate text-xs text-foreground">
                        {key.key_value}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(key.key_value);
                          toast.success("Chave copiada");
                        }}
                        className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                        aria-label="Copiar chave"
                      >
                        <Copy className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>

        {delivered && downloadsForOrder.length > 0 && (
          <div className="mt-5 rounded-xl border border-primary/25 bg-primary/5 p-4">
            <h3 className="flex items-center justify-center gap-2 text-center font-display text-sm font-semibold">
              <Download className="size-4 text-primary" /> Arquivos liberados
            </h3>
            <div className="mt-3 space-y-2">
              {downloadsForOrder.map((download) => (
                <div
                  key={download.id}
                  className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-border bg-background px-3 py-2 text-center"
                >
                  <span className="min-w-0 flex-1 truncate text-left text-sm font-medium">
                    {download.file_name}
                  </span>
                  <Button
                    size="sm"
                    onClick={() => handleDownload(download.id)}
                    disabled={downloadingId === download.id}
                  >
                    {downloadingId === download.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                    Baixar
                  </Button>
                </div>
              ))}
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              O link é temporário. Você também encontra este arquivo na sua biblioteca.
            </p>
          </div>
        )}

        {waitingTooLong && (
          <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-center text-xs leading-relaxed text-amber-200">
            A confirmação pode levar alguns minutos. Se você já concluiu o pagamento, aguarde um
            pouco mais: assim que ele for confirmado, o arquivo será liberado automaticamente aqui e
            na sua biblioteca.
          </p>
        )}

        <div className="mt-5 grid gap-2 sm:grid-cols-3">
          <Button asChild>
            <Link to="/dashboard/library">
              <Download className="size-4" /> Biblioteca
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/dashboard/orders">Meus pedidos</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/marketplace">Continuar comprando</Link>
          </Button>
        </div>

        {waiting && (
          <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <Clock className="size-3.5" /> Aguarde a confirmação do pagamento antes de fechar esta
            página.
          </p>
        )}
        {delivered && (
          <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-primary">
            <PackageCheck className="size-3.5" /> Entrega concluída em{" "}
            {formatDateTime(order.delivered_at)}
          </p>
        )}
      </div>
    </div>
  );
}
