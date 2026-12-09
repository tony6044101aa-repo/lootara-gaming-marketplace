import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Coins, Loader2, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { db } from "@/lib/db";
import { formatBRL, formatDate } from "@/lib/format";

const FEES_ADMIN_EMAIL = "marconista2301@gmail.com";

export const Route = createFileRoute("/admin-taxas")({
  head: () => ({
    meta: [
      { title: "Taxas da plataforma — LOOTARA" },
      {
        name: "description",
        content: "Painel restrito para sacar o valor das taxas da plataforma.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminTaxesPage,
});

type FeeWithdrawal = {
  id: string;
  amount_cents: number;
  pix_key: string;
  status: string;
  requested_at: string;
  processed_at: string | null;
  rejection_reason: string | null;
};

function AdminTaxesPage() {
  const { user, loading, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [pixKey, setPixKey] = useState("");

  const isFeeAdminEmail = user?.email?.toLowerCase() === FEES_ADMIN_EMAIL;

  const commissionsQuery = useQuery({
    queryKey: ["admin-taxas", "commissions"],
    queryFn: async () => {
      const { data, error } = await db
        .from("commission_records")
        .select("commission_cents, orders!inner(status)")
        .eq("orders.status", "delivered");
      if (error) throw new Error(error.message);
      return ((data ?? []) as { commission_cents: number }[]).reduce(
        (sum, row) => sum + (row.commission_cents ?? 0),
        0,
      );
    },
    enabled: Boolean(user && isFeeAdminEmail && isAdmin),
    retry: false,
  });

  const payoutFeesQuery = useQuery({
    queryKey: ["admin-taxas", "payout-fees"],
    queryFn: async () => {
      const { data, error } = await db
        .from("transactions")
        .select("amount_cents")
        .eq("type", "payout_fee")
        .eq("status", "completed");
      if (error) throw new Error(error.message);
      return ((data ?? []) as { amount_cents: number }[]).reduce(
        (sum, row) => sum + Math.max(0, row.amount_cents ?? 0),
        0,
      );
    },
    enabled: Boolean(user && isFeeAdminEmail && isAdmin),
    retry: false,
  });

  const withdrawalsQuery = useQuery({
    queryKey: ["admin-taxas", "withdrawals"],
    queryFn: async () => {
      const { data, error } = await db
        .from("platform_fee_withdrawals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return (data ?? []) as FeeWithdrawal[];
    },
    enabled: Boolean(user && isFeeAdminEmail && isAdmin),
    retry: false,
  });

  const withdrawMutation = useMutation({
    mutationFn: async () => {
      const cents = Math.round(Number(amount.replace(",", ".")) * 100);
      if (!Number.isFinite(cents) || cents <= 0) throw new Error("Informe um valor válido.");
      if (!pixKey.trim()) throw new Error("Informe sua chave Pix.");
      const { error } = await db.rpc("request_platform_fee_withdrawal", {
        p_amount_cents: cents,
        p_pix_key: pixKey.trim(),
      } as never);
      if (error) throw error;
      return cents;
    },
    onSuccess: async (cents) => {
      toast.success(`Saque de ${formatBRL(cents)} solicitado`);
      setAmount("");
      setPixKey("");
      await queryClient.invalidateQueries({ queryKey: ["admin-taxas"] });
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "";
      toast.error(
        message.includes("insufficient_balance")
          ? "Saldo de taxas insuficiente para este valor."
          : "Não foi possível solicitar o saque no momento. Tente novamente em instantes.",
      );
    },
  });

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16">
        <LoadingBlock label="Carregando painel..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para continuar"
          description="Este painel é restrito à conta da plataforma."
          action={{ label: "Entrar", to: "/login" }}
        />
      </div>
    );
  }

  if (!isFeeAdminEmail) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Painel restrito"
          description="Este acesso é exclusivo da conta da plataforma."
          icon={Coins}
        />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Painel ainda não ativado"
          description="Esta conta foi identificada, mas o acesso administrativo ainda precisa ser ativado para ela."
          icon={Coins}
        />
      </div>
    );
  }

  const saleCommissions = commissionsQuery.data ?? 0;
  const payoutFees = payoutFeesQuery.data ?? 0;
  const withdrawals = withdrawalsQuery.data ?? [];
  const alreadyRequested = withdrawals
    .filter((row) => ["requested", "processing", "paid"].includes(row.status))
    .reduce((sum, row) => sum + row.amount_cents, 0);
  const available = Math.max(0, saleCommissions + payoutFees - alreadyRequested);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    withdrawMutation.mutate();
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Plataforma"
        title="Taxas para sacar"
        description="Valor acumulado das comissões de venda e das taxas de saque, disponível para transferência."
      />

      {(commissionsQuery.error || payoutFeesQuery.error || withdrawalsQuery.error) && (
        <div className="mt-6">
          <DbError
            error={commissionsQuery.error ?? payoutFeesQuery.error ?? withdrawalsQuery.error}
          />
        </div>
      )}

      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <StatCard
          icon={Coins}
          label="Comissões de venda"
          value={formatBRL(saleCommissions)}
          tone="primary"
        />
        <StatCard icon={Wallet} label="Taxas de saque recebidas" value={formatBRL(payoutFees)} />
        <StatCard icon={Wallet} label="Disponível para sacar" value={formatBRL(available)} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <form
          onSubmit={submit}
          className="rounded-2xl border border-border bg-card p-5 text-center"
        >
          <h2 className="font-display text-lg font-semibold">Solicitar saque das taxas</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Informe o valor e sua chave Pix. O andamento aparece ao lado.
          </p>
          <label className="mt-4 block text-left">
            <span className="mb-1 block text-xs text-muted-foreground">Valor (R$)</span>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0,00"
              className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <label className="mt-3 block text-left">
            <span className="mb-1 block text-xs text-muted-foreground">Chave Pix</span>
            <input
              value={pixKey}
              onChange={(event) => setPixKey(event.target.value)}
              placeholder="CPF, e-mail, telefone ou chave aleatória"
              className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <Button
            type="submit"
            className="mt-4 w-full"
            disabled={withdrawMutation.isPending || available <= 0}
          >
            {withdrawMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Solicitar saque
          </Button>
          {available <= 0 && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Ainda não há taxas disponíveis para saque.
            </p>
          )}
        </form>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-display text-lg font-semibold">Solicitações</h2>
          {withdrawalsQuery.isLoading ? (
            <LoadingBlock label="Carregando solicitações..." />
          ) : withdrawals.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Nenhuma solicitação registrada ainda.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {withdrawals.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="text-sm font-semibold">{formatBRL(row.amount_cents)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(row.requested_at)} · {row.pix_key}
                    </p>
                    {row.rejection_reason && (
                      <p className="mt-1 text-[11px] text-destructive">{row.rejection_reason}</p>
                    )}
                  </div>
                  <StatusBadge status={row.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
