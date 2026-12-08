import { Link, Outlet, createFileRoute } from "@tanstack/react-router";
import {
  Download,
  Heart,
  LayoutDashboard,
  LogIn,
  ReceiptText,
  Shield,
  Store,
  Wallet,
} from "lucide-react";

import { EmptyState, LoadingBlock, StatusBadge } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Meu painel — LOOTARA" },
      {
        name: "description",
        content: "Gerencie pedidos, downloads, favoritos e sua conta LOOTARA.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardLayout,
});

const LINKS = [
  { to: "/dashboard", label: "Visão geral", icon: LayoutDashboard, exact: true },
  { to: "/dashboard/orders", label: "Meus pedidos", icon: ReceiptText },
  { to: "/dashboard/library", label: "Biblioteca", icon: Download },
  { to: "/dashboard/favorites", label: "Favoritos", icon: Heart },
] as const;

export function DashboardLayout() {
  const { user, loading, roles, isSeller, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <LoadingBlock label="Carregando sua conta..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para acessar seu painel"
          description="Pedidos, downloads, favoritos e dados da conta ficam disponíveis apenas para você."
          icon={LogIn}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/login" search={{ redirect: "/dashboard" }}>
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

  const name = user.user_metadata?.["display_name"] || user.email || "Jogador";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-xl bg-gradient-to-br from-primary to-secondary font-display text-base font-bold text-primary-foreground">
                {initials(name)}
              </span>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold">{name}</p>
                <p className="truncate text-[11px] text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {roles.map((role) => (
                <span
                  key={role}
                  className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground"
                >
                  {role}
                </span>
              ))}
              {isSeller && <StatusBadge status="active" />}
            </div>
          </div>

          <nav className="mt-3 space-y-1 rounded-2xl border border-border bg-card p-2">
            {LINKS.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                activeOptions={{ exact: "exact" in link ? link.exact : false }}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground",
                )}
                activeProps={{ className: "bg-primary/10 text-primary" }}
              >
                <link.icon className="size-4" />
                {link.label}
              </Link>
            ))}
            {isSeller && (
              <>
                <div className="my-2 h-px bg-border" />
                <Link
                  to="/seller"
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  activeProps={{ className: "bg-primary/10 text-primary" }}
                >
                  <Store className="size-4" /> Minha loja
                </Link>
                <Link
                  to="/dashboard/withdrawals"
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  activeProps={{ className: "bg-primary/10 text-primary" }}
                >
                  <Wallet className="size-4" /> Saques
                </Link>
              </>
            )}
            {isAdmin && (
              <Link
                to="/admin"
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
                activeProps={{ className: "bg-primary/10 text-primary" }}
              >
                <Shield className="size-4" /> Administração
              </Link>
            )}
          </nav>

          <div className="mt-3 rounded-2xl border border-primary/25 bg-primary/5 p-4">
            <p className="font-display text-sm font-semibold">Comissão fixa de 1,99%</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Sem taxas ocultas. Vendedores recebem automaticamente após cada venda elegível.
            </p>
            {!isSeller && (
              <Button asChild size="sm" className="mt-3 w-full">
                <Link to="/seller">Abrir minha loja</Link>
              </Button>
            )}
          </div>
        </aside>

        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
