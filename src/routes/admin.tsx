import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Boxes,
  Check,
  Coins,
  Copy,
  Loader2,
  Package,
  ReceiptText,
  Search,
  Shield,
  ShieldAlert,
  Store,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  DbError,
  EmptyState,
  LoadingBlock,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchAdminData, fetchAdminStats } from "@/lib/catalog";
import { db } from "@/lib/db";
import {
  createLegasDeposit,
  getLegasDepositStatus,
  getLegasGames,
  getLegasWallet,
  importLegasAccount,
  searchLegasAccounts,
  syncLegasCatalog,
  type LegasAccountSummary,
  type LegasDeposit,
} from "@/lib/legas.functions";
import { formatBRL, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Administração — LOOTARA" },
      { name: "description", content: "Painel administrativo da LOOTARA." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

const TABS = [
  { id: "payouts", label: "Saques", icon: Wallet },
  { id: "sellers", label: "Vendedores", icon: Store },
  { id: "products", label: "Produtos", icon: Package },
  { id: "orders", label: "Pedidos", icon: ReceiptText },
  { id: "supplier", label: "Fornecedor", icon: Boxes },
] as const;

type AdminTab = (typeof TABS)[number]["id"];

type SellerRow = {
  id: string;
  user_id: string;
  status: string;
  display_name: string;
  created_at: string;
};
type ProductRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  price_cents: number;
  sales_count: number;
  seller_id: string;
  created_at: string;
};
type PayoutRow = {
  id: string;
  seller_id: string;
  amount_cents: number;
  fee_bps?: number | null;
  fee_cents?: number | null;
  net_cents?: number | null;
  status: string;
  method: string | null;
  requested_at: string;
  rejection_reason?: string | null;
};
type OrderRow = {
  id: string;
  order_number: string;
  buyer_id: string;
  status: string;
  total_cents: number;
  platform_fee_cents: number;
  created_at: string;
};

function AdminPage() {
  const { user, loading, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>("payouts");
  const [search, setSearch] = useState("");

  const adminQuery = useQuery({
    queryKey: ["admin", "data"],
    queryFn: fetchAdminData,
    enabled: Boolean(isAdmin),
    retry: false,
  });
  const statsQuery = useQuery({
    queryKey: ["admin", "stats"],
    queryFn: fetchAdminStats,
    enabled: Boolean(isAdmin),
    retry: false,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "data"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "stats"] }),
    ]);
  };

  const setSellerStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await db.from("sellers").update({ status }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success("Vendedor atualizado");
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });

  const setProductStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await db.from("products").update({ status }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success("Produto atualizado");
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });

  const reviewPayout = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error } = await db.rpc("process_payout", {
        p_payout_id: id,
        p_approve: approve,
        p_reason: approve ? null : "Revisão manual do administrador",
      } as never);
      if (error) throw new Error(error.message);
    },
    onSuccess: async (_data, variables) => {
      toast.success(variables.approve ? "Saque aprovado" : "Saque rejeitado");
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });

  const sellers = (adminQuery.data?.sellers ?? []) as SellerRow[];
  const products = (adminQuery.data?.products ?? []) as ProductRow[];
  const payouts = (adminQuery.data?.payouts ?? []) as PayoutRow[];
  const orders = (adminQuery.data?.orders ?? []) as OrderRow[];
  const stats = statsQuery.data;

  const sellerName = new Map(sellers.map((seller) => [seller.id, seller.display_name]));
  const term = search.trim().toLowerCase();

  const filteredPayouts = payouts.filter(
    (payout) =>
      !term ||
      payout.id.toLowerCase().includes(term) ||
      (sellerName.get(payout.seller_id) ?? "").toLowerCase().includes(term),
  );
  const filteredSellers = sellers.filter(
    (seller) =>
      !term ||
      seller.display_name.toLowerCase().includes(term) ||
      seller.user_id.toLowerCase().includes(term),
  );
  const filteredProducts = products.filter(
    (product) =>
      !term ||
      product.name.toLowerCase().includes(term) ||
      product.seller_id.toLowerCase().includes(term),
  );
  const filteredOrders = orders.filter(
    (order) => !term || order.order_number.toLowerCase().includes(term),
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <LoadingBlock label="Verificando permissões..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para acessar a administração"
          description="Esta área é restrita a administradores da LOOTARA."
          icon={ShieldAlert}
          action={{ label: "Entrar", to: "/login" }}
        />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Acesso restrito"
          description="Sua conta não possui o papel de administrador. Fale com a equipe LOOTARA se precisar de acesso."
          icon={ShieldAlert}
          action={{ label: "Voltar ao início", to: "/" }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Administração"
        title="Central de controle LOOTARA"
        description="Gerencie vendedores, produtos, pedidos e solicitações de saque. Todas as ações são registradas pelas políticas de administrador."
        actions={
          <Button asChild variant="outline">
            <Link to="/marketplace">Ver marketplace</Link>
          </Button>
        }
      />

      {(adminQuery.error || statsQuery.error) && (
        <div className="mt-6">
          <DbError error={adminQuery.error ?? statsQuery.error} />
        </div>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Coins}
          label="Receita paga"
          value={formatBRL(stats?.revenueCents ?? 0)}
          tone="primary"
        />
        <StatCard
          icon={Shield}
          label="Comissão LOOTARA"
          value={formatBRL(stats?.commissionCents ?? 0)}
          tone="secondary"
        />
        <StatCard
          icon={ReceiptText}
          label="Pedidos pagos"
          value={stats?.paidOrderCount ?? 0}
          hint={`${stats?.orderCount ?? 0} pedidos no total`}
        />
        <StatCard
          icon={Wallet}
          label="Saques pendentes"
          value={stats?.openPayouts ?? 0}
          hint="Aguardando revisão"
        />
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition",
                tab === item.id
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <item.icon className="size-3.5" />
              {item.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto block w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar na seção"
            className="h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary/60"
          />
        </label>
      </div>

      <div className="mt-4 rounded-2xl border border-border bg-card">
        {adminQuery.isLoading ? (
          <LoadingBlock label="Carregando dados administrativos..." />
        ) : tab === "payouts" ? (
          <PayoutsTable
            payouts={filteredPayouts}
            sellerName={sellerName}
            pending={reviewPayout.isPending}
            onReview={(id, approve) => reviewPayout.mutate({ id, approve })}
          />
        ) : tab === "sellers" ? (
          <SellersTable
            sellers={filteredSellers}
            pending={setSellerStatus.isPending}
            onToggle={(id, status) => setSellerStatus.mutate({ id, status })}
          />
        ) : tab === "products" ? (
          <ProductsTable
            products={filteredProducts}
            sellerName={sellerName}
            pending={setProductStatus.isPending}
            onToggle={(id, status) => setProductStatus.mutate({ id, status })}
          />
        ) : tab === "supplier" ? (
          <div className="p-5">
            <SupplierSection onImported={refresh} />
          </div>
        ) : (
          <OrdersTable orders={filteredOrders} />
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" /> {stats?.userCount ?? 0} contas
        </span>
        <span className="inline-flex items-center gap-1">
          <Store className="size-3.5" /> {stats?.sellerCount ?? 0} vendedores
        </span>
        <span className="inline-flex items-center gap-1">
          <Package className="size-3.5" /> {stats?.productCount ?? 0} produtos
        </span>
        <span className="inline-flex items-center gap-1">
          <BadgeCheck className="size-3.5" /> Comissão fixa de 5,00%
        </span>
      </div>
    </div>
  );
}

function PayoutsTable({
  payouts,
  sellerName,
  pending,
  onReview,
}: {
  payouts: PayoutRow[];
  sellerName: Map<string, string>;
  pending: boolean;
  onReview: (id: string, approve: boolean) => void;
}) {
  if (payouts.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="Nenhum saque encontrado"
          description="Novas solicitações de saque aparecerão aqui."
          icon={Wallet}
        />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {payouts.map((payout) => (
        <li key={payout.id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {sellerName.get(payout.seller_id) ?? "Vendedor"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {formatBRL(payout.amount_cents)} · {payout.method ?? "pix"} ·{" "}
              {formatDate(payout.requested_at)}
              {(payout.fee_cents ?? 0) > 0 &&
                ` · taxa ${formatBRL(payout.fee_cents ?? 0)} · líquido ${formatBRL(
                  payout.net_cents ?? payout.amount_cents,
                )}`}
            </p>
            {payout.rejection_reason && (
              <p className="mt-1 text-[11px] text-destructive">{payout.rejection_reason}</p>
            )}
          </div>
          <StatusBadge status={payout.status} />
          {payout.status === "requested" && (
            <div className="flex items-center gap-1.5">
              <Button size="sm" onClick={() => onReview(payout.id, true)} disabled={pending}>
                {pending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Check className="size-3.5" />
                )}{" "}
                Aprovar
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onReview(payout.id, false)}
                disabled={pending}
              >
                <X className="size-3.5" /> Rejeitar
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function SellersTable({
  sellers,
  pending,
  onToggle,
}: {
  sellers: SellerRow[];
  pending: boolean;
  onToggle: (id: string, status: string) => void;
}) {
  if (sellers.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="Nenhum vendedor encontrado"
          description="Lojas criadas aparecerão nesta lista."
          icon={Store}
        />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {sellers.map((seller) => (
        <li key={seller.id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{seller.display_name}</p>
            <p className="text-[11px] text-muted-foreground">
              Desde {formatDate(seller.created_at)} · ID {seller.user_id.slice(0, 8)}
            </p>
          </div>
          <StatusBadge status={seller.status} />
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => onToggle(seller.id, seller.status === "active" ? "suspended" : "active")}
          >
            {seller.status === "active" ? "Suspender" : "Reativar"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function ProductsTable({
  products,
  sellerName,
  pending,
  onToggle,
}: {
  products: ProductRow[];
  sellerName: Map<string, string>;
  pending: boolean;
  onToggle: (id: string, status: string) => void;
}) {
  if (products.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="Nenhum produto encontrado"
          description="Produtos publicados aparecerão nesta lista."
          icon={Package}
        />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {products.map((product) => (
        <li key={product.id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <Link
              to="/product/$slug"
              params={{ slug: product.slug }}
              className="text-sm font-semibold hover:text-primary"
            >
              {product.name}
            </Link>
            <p className="text-[11px] text-muted-foreground">
              {sellerName.get(product.seller_id) ?? "Vendedor"} · {formatBRL(product.price_cents)} ·{" "}
              {product.sales_count} vendas
            </p>
          </div>
          <StatusBadge status={product.status} />
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              onToggle(product.id, product.status === "active" ? "suspended" : "active")
            }
          >
            {product.status === "active" ? "Suspender" : "Publicar"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function OrdersTable({ orders }: { orders: OrderRow[] }) {
  if (orders.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="Nenhum pedido encontrado"
          description="Pedidos finalizados aparecerão nesta lista."
          icon={ReceiptText}
        />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {orders.map((order) => (
        <li key={order.id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs font-semibold">{order.order_number}</p>
            <p className="text-[11px] text-muted-foreground">
              {formatDate(order.created_at)} · comprador {order.buyer_id.slice(0, 8)} · comissão{" "}
              {formatBRL(order.platform_fee_cents)}
            </p>
          </div>
          <span className="text-sm font-semibold">{formatBRL(order.total_cents)}</span>
          <StatusBadge status={order.status} />
        </li>
      ))}
    </ul>
  );
}

function SupplierSection({ onImported }: { onImported: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const callGames = useServerFn(getLegasGames);
  const callAccounts = useServerFn(searchLegasAccounts);
  const callWallet = useServerFn(getLegasWallet);
  const callCreateDeposit = useServerFn(createLegasDeposit);
  const callDepositStatus = useServerFn(getLegasDepositStatus);
  const callImport = useServerFn(importLegasAccount);
  const callSync = useServerFn(syncLegasCatalog);
  const [syncLimit, setSyncLimit] = useState("25");

  const [game, setGame] = useState("steam");
  const [page, setPage] = useState(1);
  const [markup, setMarkup] = useState("20");
  const [depositAmount, setDepositAmount] = useState("100");
  const [deposit, setDeposit] = useState<LegasDeposit | null>(null);

  const gamesQuery = useQuery({
    queryKey: ["supplier", "games"],
    queryFn: () => callGames({ data: undefined }),
    retry: false,
  });
  const walletQuery = useQuery({
    queryKey: ["supplier", "wallet"],
    queryFn: () => callWallet({ data: undefined }),
    retry: false,
  });
  const accountsQuery = useQuery({
    queryKey: ["supplier", "accounts", game, page],
    queryFn: () => callAccounts({ data: { game, page, perPage: 24 } }),
    retry: false,
  });

  const markupPercent = Math.min(50, Math.max(0, Number(markup.replace(",", ".")) || 0));

  const importMutation = useMutation({
    mutationFn: async (account: LegasAccountSummary) =>
      callImport({ data: { game, itemId: account.item_id, markupPercent } }),
    onSuccess: async (result) => {
      toast.success(
        result.alreadyExists ? "Este item já está no marketplace" : "Produto importado com sucesso",
      );
      await onImported();
      await queryClient.invalidateQueries({ queryKey: ["admin", "data"] });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Não foi possível importar o item."),
  });

  const syncMutation = useMutation({
    mutationFn: async () =>
      callSync({
        data: {
          game,
          limit: Number(syncLimit) || 25,
          markupPercent,
        },
      }),
    onSuccess: async (result) => {
      toast.success(
        `Sincronizado: ${result.imported} importado(s), ${result.skipped} já existia(m), ${result.failed} falha(s)`,
      );
      await onImported();
      await queryClient.invalidateQueries({ queryKey: ["admin", "data"] });
      await queryClient.invalidateQueries({ queryKey: ["supplier", "accounts", game, page] });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : "Não foi possível sincronizar o catálogo.",
      ),
  });

  const depositMutation = useMutation({
    mutationFn: async () => {
      const amountCents = Math.round(Number(depositAmount.replace(",", ".")) * 100);
      return callCreateDeposit({ data: { amountCents } });
    },
    onSuccess: (result) => {
      setDeposit(result);
      toast.success("Depósito criado");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o depósito."),
  });

  const statusMutation = useMutation({
    mutationFn: async (depositId: string) => callDepositStatus({ data: { depositId } }),
    onSuccess: async (result) => {
      toast.success(
        result.status === "completed"
          ? "Depósito concluído — saldo atualizado"
          : `Status do depósito: ${result.status}`,
      );
      await queryClient.invalidateQueries({ queryKey: ["supplier", "wallet"] });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : "Não foi possível consultar o depósito.",
      ),
  });

  const games = gamesQuery.data ?? [{ slug: "steam", name: "Steam" }];
  const accounts = accountsQuery.data?.accounts ?? [];
  const totalPages = accountsQuery.data?.totalPages ?? 1;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="rounded-2xl border border-border bg-surface/50 p-5">
          <h3 className="flex items-center gap-2 font-display text-base font-semibold">
            <Wallet className="size-4 text-primary" /> Carteira do fornecedor
          </h3>
          <p className="mt-2 text-xs text-muted-foreground">
            Saldo usado para comprar contas automaticamente após o pagamento do cliente.
          </p>
          {walletQuery.isLoading ? (
            <LoadingBlock label="Consultando carteira..." />
          ) : walletQuery.error ? (
            <DbError error={walletQuery.error} />
          ) : (
            <p className="mt-4 font-display text-3xl font-bold">
              {formatBRL(walletQuery.data?.balanceCents ?? 0)}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <input
              inputMode="decimal"
              value={depositAmount}
              onChange={(event) => setDepositAmount(event.target.value)}
              placeholder="100,00"
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
            />
            <Button
              type="button"
              onClick={() => depositMutation.mutate()}
              disabled={depositMutation.isPending}
            >
              {depositMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Gerar Pix
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Depósito entre R$ 5,00 e R$ 1.000,00.
          </p>

          {deposit && (
            <div className="mt-4 space-y-3 rounded-xl border border-border bg-background p-4 text-center">
              {deposit.qrCodeBase64 && (
                <img
                  src={`data:image/png;base64,${deposit.qrCodeBase64}`}
                  alt="QR Code do depósito"
                  className="mx-auto size-44 rounded-lg bg-white p-1"
                />
              )}
              {deposit.copyPaste && (
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={deposit.copyPaste}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-[11px] outline-none"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard.writeText(deposit.copyPaste ?? "");
                      toast.success("Código copiado");
                    }}
                  >
                    <Copy className="size-3.5" /> Copiar
                  </Button>
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => statusMutation.mutate(deposit.depositId)}
                disabled={statusMutation.isPending || !deposit.depositId}
              >
                {statusMutation.isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                Verificar depósito
              </Button>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-surface/50 p-5">
          <h3 className="font-display text-base font-semibold">Importar para o marketplace</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            O item entra como produto pago da loja da plataforma. Após o pagamento do cliente, a
            conta é adquirida no fornecedor e entregue automaticamente.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Jogo</span>
              <select
                value={game}
                onChange={(event) => {
                  setGame(event.target.value);
                  setPage(1);
                }}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
              >
                {games.map((option) => (
                  <option key={option.slug} value={option.slug}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Margem (%)</span>
              <input
                inputMode="decimal"
                value={markup}
                onChange={(event) => setMarkup(event.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Preço de venda = preço base do fornecedor + margem (máx. 50%).
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={syncLimit}
              onChange={(event) => setSyncLimit(event.target.value)}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary/60"
              aria-label="Quantidade para sincronizar"
            >
              <option value="10">10 itens</option>
              <option value="25">25 itens</option>
              <option value="50">50 itens</option>
              <option value="100">100 itens</option>
            </select>
            <Button
              type="button"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
            >
              {syncMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Boxes className="size-4" />
              )}
              Sincronizar catálogo
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Importa os primeiros itens do jogo selecionado que ainda não estão no marketplace.
          </p>
        </div>
      </div>

      {accountsQuery.isLoading ? (
        <LoadingBlock label="Carregando catálogo..." />
      ) : accountsQuery.error ? (
        <DbError error={accountsQuery.error} />
      ) : accounts.length === 0 ? (
        <EmptyState
          title="Nenhum item encontrado"
          description="Troque o jogo ou avance as páginas."
          icon={Boxes}
        />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {accounts.map((account) => {
            const saleCents = Math.round(account.priceCents * (1 + markupPercent / 100));
            const importing =
              importMutation.isPending && importMutation.variables?.item_id === account.item_id;
            return (
              <li key={account.item_id} className="flex flex-wrap items-center gap-3 p-4">
                {account.coverUrl ? (
                  <img
                    src={account.coverUrl}
                    alt=""
                    className="size-12 shrink-0 rounded-lg object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-surface text-primary">
                    <Package className="size-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{account.title}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Base {formatBRL(account.priceCents)} · Venda {formatBRL(saleCents)}
                    {account.warranty ? ` · ${account.warranty}` : ""}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => importMutation.mutate(account)}
                  disabled={importMutation.isPending}
                >
                  {importing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  Importar
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Anterior
          </Button>
          <span className="px-2 text-xs text-muted-foreground">
            Página {page} de {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </div>
  );
}
