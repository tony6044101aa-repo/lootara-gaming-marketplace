import { Link } from "@tanstack/react-router";
import { AlertTriangle, Loader2, PackageOpen, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 border-b border-border pb-8 text-center">
      <div className="flex flex-col items-center">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-primary">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        {description && (
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionHeading({
  title,
  description,
  href,
  linkLabel = "Ver tudo",
}: {
  title: string;
  description?: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="mb-5 flex flex-col items-center gap-2 text-center">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {href && (
        <Link
          to={href}
          className="shrink-0 text-xs font-semibold uppercase tracking-wider text-primary hover:underline"
        >
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon?: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "primary" | "secondary";
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        {Icon && (
          <span
            className={cn(
              "grid size-8 place-items-center rounded-lg",
              tone === "primary" && "bg-primary/10 text-primary",
              tone === "secondary" && "bg-secondary/10 text-secondary",
              tone === "default" && "bg-muted text-muted-foreground",
            )}
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className="mt-3 font-display text-2xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon: Icon = PackageOpen,
  action,
}: {
  title: string;
  description: string;
  icon?: LucideIcon;
  action?: { label: string; to: string } | ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface/40 px-6 py-16 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Icon className="size-6" />
      </span>
      <h3 className="mt-4 text-center font-display text-lg font-semibold">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-center text-sm text-muted-foreground">
        {description}
      </p>
      {action && (
        <div className="mt-5">
          {typeof action === "object" && "label" in action && "to" in action ? (
            <Button asChild>
              <Link to={action.to}>{action.label}</Link>
            </Button>
          ) : (
            action
          )}
        </div>
      )}
    </div>
  );
}

export function LoadingBlock({ label = "Carregando..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-6 py-16 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      {label}
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  paid: "Pago",
  processing: "Processando",
  delivered: "Entregue",
  cancelled: "Cancelado",
  refunded: "Reembolsado",
  failed: "Falhou",
  active: "Ativo",
  draft: "Rascunho",
  suspended: "Suspenso",
  archived: "Arquivado",
  requested: "Solicitado",
  rejected: "Rejeitado",
  succeeded: "Aprovado",
  open: "Aberto",
};

const STATUS_TONES: Record<string, string> = {
  delivered: "border-primary/40 bg-primary/10 text-primary",
  paid: "border-primary/40 bg-primary/10 text-primary",
  processing: "border-secondary/40 bg-secondary/10 text-secondary",
  active: "border-primary/40 bg-primary/10 text-primary",
  succeeded: "border-primary/40 bg-primary/10 text-primary",
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  requested: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  draft: "border-border bg-muted text-muted-foreground",
  cancelled: "border-border bg-muted text-muted-foreground",
  refunded: "border-border bg-muted text-muted-foreground",
  suspended: "border-destructive/40 bg-destructive/10 text-destructive",
  failed: "border-destructive/40 bg-destructive/10 text-destructive",
  rejected: "border-destructive/40 bg-destructive/10 text-destructive",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize",
        STATUS_TONES[status] ?? "border-border bg-muted text-muted-foreground",
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function DbError({ error }: { error: unknown }) {
  const raw = error instanceof Error ? error.message : String(error);
  const missingTable =
    raw.includes("PGRST205") ||
    raw.toLowerCase().includes("could not find the table") ||
    raw.toLowerCase().includes("schema cache");

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div>
        <p className="font-display text-sm font-semibold text-foreground">
          {missingTable
            ? "Banco de dados ainda não inicializado"
            : "Não foi possível carregar os dados"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {missingTable
            ? "A migração inicial do Supabase precisa ser aplicada antes de usar o marketplace. O restante da interface já está pronto."
            : raw}
        </p>
        {!missingTable && <p className="mt-2 break-all text-xs text-muted-foreground/80">{raw}</p>}
      </div>
    </div>
  );
}
