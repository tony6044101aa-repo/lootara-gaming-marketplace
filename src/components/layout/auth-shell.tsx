import { Gamepad2, ShieldCheck, Zap } from "lucide-react";
import type { ReactNode } from "react";

import { LootaraLogo } from "@/components/brand/logo";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:px-8">
      <div className="hidden lg:block">
        <div className="relative overflow-hidden rounded-3xl border border-border bg-card/60 p-8">
          <div className="absolute -right-20 -top-20 size-64 rounded-full bg-primary/10 blur-3xl" />
          <div className="absolute -bottom-24 -left-16 size-64 rounded-full bg-secondary/15 blur-3xl" />
          <div className="relative">
            <LootaraLogo />
            <h2 className="mt-8 font-display text-3xl font-bold leading-tight">
              Sua conta abre as portas do <span className="text-gradient">universo gamer</span>.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Compre, baixe, favorite e acompanhe pedidos. Se você cria conteúdo, abra sua loja e
              receba por cada venda com a menor comissão do mercado.
            </p>
            <ul className="mt-7 space-y-3 text-sm">
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                Entrega digital automática assim que o pagamento é confirmado.
              </li>
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                Pagamentos processados pelo Stripe. Seus dados nunca passam pela LOOTARA.
              </li>
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <Gamepad2 className="mt-0.5 size-4 shrink-0 text-primary" />
                Mods, games, gift cards, recargas e recursos de criadores independentes.
              </li>
            </ul>
            <div className="mt-8 grid grid-cols-3 gap-2 border-t border-border pt-5 text-center">
              <div>
                <p className="font-display text-lg font-bold text-primary">5,00%</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Comissão
                </p>
              </div>
              <div>
                <p className="font-display text-lg font-bold text-primary">24/7</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Entrega
                </p>
              </div>
              <div>
                <p className="font-display text-lg font-bold text-primary">100%</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Digital
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-md">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-2xl shadow-black/30 sm:p-8">
          <div className="lg:hidden">
            <LootaraLogo />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight lg:mt-0">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-muted-foreground">{footer}</div>}
      </div>
    </div>
  );
}
