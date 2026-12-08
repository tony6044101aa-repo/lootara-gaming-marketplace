import { Link } from "@tanstack/react-router";
import { Github, Instagram, MessageCircle } from "lucide-react";

import { LootaraLogo } from "@/components/brand/logo";

const COLUMNS = [
  {
    title: "Marketplace",
    links: [
      { label: "Explorar tudo", to: "/marketplace" },
      { label: "Mods", to: "/mods" },
      { label: "Jogos digitais", to: "/marketplace", search: { type: "game" } },
      { label: "Gift cards", to: "/marketplace", search: { type: "gift_card" } },
      { label: "Recargas", to: "/marketplace", search: { type: "topup" } },
    ],
  },
  {
    title: "Vender",
    links: [
      { label: "Começar a vender", to: "/seller" },
      { label: "Minha loja", to: "/seller" },
      { label: "Comissões", to: "/seller" },
      { label: "Saques", to: "/seller" },
    ],
  },
  {
    title: "Conta",
    links: [
      { label: "Meu painel", to: "/dashboard" },
      { label: "Meus pedidos", to: "/dashboard/orders" },
      { label: "Biblioteca", to: "/dashboard/library" },
      { label: "Favoritos", to: "/dashboard/favorites" },
    ],
  },
] as const;

const LEGAL_LINKS = [
  { label: "Termos de uso", slug: "terms" },
  { label: "Privacidade", slug: "privacy" },
  { label: "Reembolsos", slug: "refund" },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface/60">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 text-center sm:px-6 lg:grid-cols-[1.4fr_repeat(4,1fr)] lg:text-left lg:px-8">
        <div className="mx-auto max-w-xs lg:mx-0">
          <LootaraLogo />
          <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
            Mods, games, itens digitais e tudo o que gamers precisam em um só universo. Compra
            protegida, entrega automática e vendedores independentes.
          </p>
          <div className="mt-5 flex items-center justify-center gap-2 lg:justify-start">
            <a
              href="https://github.com/tony6044101aa-repo"
              target="_blank"
              rel="noreferrer"
              className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground transition hover:border-primary/60 hover:text-foreground"
              aria-label="GitHub"
            >
              <Github className="size-4" />
            </a>
            <a
              href="https://instagram.com"
              target="_blank"
              rel="noreferrer"
              className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground transition hover:border-primary/60 hover:text-foreground"
              aria-label="Instagram"
            >
              <Instagram className="size-4" />
            </a>
            <a
              href="https://discord.com"
              target="_blank"
              rel="noreferrer"
              className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground transition hover:border-primary/60 hover:text-foreground"
              aria-label="Discord"
            >
              <MessageCircle className="size-4" />
            </a>
          </div>
        </div>

        {COLUMNS.map((column) => (
          <div key={column.title}>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground">
              {column.title}
            </h3>
            <ul className="mt-4 space-y-2.5">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.to}
                    {...("search" in link ? { search: link.search } : {})}
                    className="text-sm text-muted-foreground transition-colors hover:text-primary"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}

        <div>
          <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground">
            Institucional
          </h3>
          <ul className="mt-4 space-y-2.5">
            {LEGAL_LINKS.map((link) => (
              <li key={link.label}>
                <Link
                  to="/legal/$slug"
                  params={{ slug: link.slug }}
                  className="text-sm text-muted-foreground transition-colors hover:text-primary"
                >
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/community"
                className="text-sm text-muted-foreground transition-colors hover:text-primary"
              >
                Comunidade
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-2 px-4 py-5 text-center text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-6 lg:px-8 lg:text-left">
          <p>© {new Date().getFullYear()} LOOTARA. Todos os direitos reservados.</p>
          <p>
            Comissão fixa da plataforma: <span className="text-foreground">1,99%</span> por venda
            elegível.
          </p>
        </div>
      </div>
    </footer>
  );
}
