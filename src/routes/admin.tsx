import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  BadgeCheck,
  Check,
  Coins,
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

      {user?.email?.toLowerCase() === "marconista2301@gmail.com" && (
        <div className="mt-6 flex justify-center">
          <Button asChild>
            <Link to="/admin-taxas">
              <Wallet className="size-4" /> Sacar taxas da plataforma
            </Link>
          </Button>
        </div>
      )}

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
