import { Link, useNavigate } from "@tanstack/react-router";
import {
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Shield,
  ShoppingCart,
  Store,
  User,
  X,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { LootaraLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Explorar", to: "/marketplace" },
  { label: "Mods", to: "/mods" },
  { label: "Games", to: "/marketplace", search: { type: "game" } },
  { label: "Gift Cards", to: "/marketplace", search: { type: "gift_card" } },
  { label: "Recargas", to: "/marketplace", search: { type: "topup" } },
  { label: "Comunidade", to: "/community" },
] as const;

export function SiteHeader() {
  const navigate = useNavigate();
  const { user, loading, isAdmin, isSeller, signOut } = useAuth();
  const { count } = useCart();
  const [query, setQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    setMobileOpen(false);
    navigate({ to: "/marketplace", search: term ? { search: term } : {} });
  }

  async function handleSignOut() {
    await signOut();
    navigate({ to: "/" });
  }

  const accountLabel = user?.user_metadata?.["display_name"] || user?.email || "Minha conta";

  return (
    <header className="sticky top-0 z-50 border-b border-border/80 bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground md:hidden"
          onClick={() => setMobileOpen((open) => !open)}
          aria-label="Abrir menu"
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>

        <LootaraLogo />

        <nav className="ml-4 hidden items-center gap-1 lg:flex">
          {NAV.map((item) => (
            <Link
              key={item.label}
              to={item.to}
              {...("search" in item ? { search: item.search } : {})}
              className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              activeProps={{ className: "text-foreground bg-accent" }}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <form onSubmit={submitSearch} className="ml-auto hidden max-w-xs flex-1 md:block">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar mods, games, gift cards..."
              className="h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm text-foreground outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
          </label>
        </form>

        <div className="ml-auto flex items-center gap-1.5 md:ml-0">
          <Link
            to="/cart"
            className="relative grid size-10 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
            aria-label="Carrinho"
          >
            <ShoppingCart className="size-5" />
            {count > 0 && (
              <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </Link>

          {loading ? (
            <div className="size-10 animate-pulse rounded-xl bg-muted" />
          ) : user ? (
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-border p-1.5 pr-2.5 transition hover:border-primary/50 [&::-webkit-details-marker]:hidden">
                <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-primary to-secondary text-xs font-bold text-primary-foreground">
                  {initials(accountLabel)}
                </span>
                <span className="hidden max-w-24 truncate text-xs font-medium sm:block">
                  {accountLabel}
                </span>
              </summary>
              <div className="absolute right-0 top-12 w-56 overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-2xl">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold">{accountLabel}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
                <div className="my-1 h-px bg-border" />
                <MenuLink
                  to="/dashboard"
                  icon={<LayoutDashboard className="size-4" />}
                  label="Meu painel"
                />
                <MenuLink
                  to="/dashboard/orders"
                  icon={<ShoppingCart className="size-4" />}
                  label="Meus pedidos"
                />
                <MenuLink
                  to="/dashboard/library"
                  icon={<Heart className="size-4" />}
                  label="Biblioteca"
                />
                {isSeller && (
                  <MenuLink to="/seller" icon={<Store className="size-4" />} label="Minha loja" />
                )}
                {isAdmin && (
                  <MenuLink
                    to="/admin"
                    icon={<Shield className="size-4" />}
                    label="Administração"
                  />
                )}
                <div className="my-1 h-px bg-border" />
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
                >
                  <LogOut className="size-4" />
                  Sair
                </button>
              </div>
            </details>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <Button asChild variant="ghost" size="sm">
                <Link to="/login">Entrar</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/register">Criar conta</Link>
              </Button>
            </div>
          )}

          {!user && !loading && (
            <Link
              to="/login"
              className="grid size-10 place-items-center rounded-xl border border-border text-muted-foreground sm:hidden"
              aria-label="Entrar"
            >
              <User className="size-5" />
            </Link>
          )}
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-border bg-background px-4 pb-5 pt-3 md:hidden">
          <form onSubmit={submitSearch} className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar na LOOTARA"
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary/60"
            />
          </form>
          <div className="grid gap-1">
            {NAV.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                {...("search" in item ? { search: item.search } : {})}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
            {!user && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button asChild variant="outline">
                  <Link to="/login" onClick={() => setMobileOpen(false)}>
                    Entrar
                  </Link>
                </Button>
                <Button asChild>
                  <Link to="/register" onClick={() => setMobileOpen(false)}>
                    Criar conta
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function MenuLink({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground"
    >
      {icon}
      {label}
    </Link>
  );
}
