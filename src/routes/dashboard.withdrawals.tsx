import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Banknote, Clock3, ArrowDownToLine, Loader2, Wallet } from "lucide-react";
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
import { fetchSellerDashboard } from "@/lib/catalog";
import { db } from "@/lib/db";
import {
  formatBpsPercent,
  parseBrlInputToCents,
  PIX_PAYOUT_FEE_BPS,
  PIX_PAYOUT_MIN_FEE_CENTS,
  pixPayoutFeeCents,
} from "@/lib/fees";
import { formatBRL, formatDate } from "@/lib/format";

export const Route = createFileRoute("/dashboard/withdrawals")({
  component: WithdrawalsPage,
});

function WithdrawalsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("pix");

  const dashboardQuery = useQuery({
    queryKey: ["seller", "dashboard", user?.id],
    queryFn: () => fetchSellerDashboard(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  const amountCents = parseBrlInputToCents(amount);
  const payoutFeeCents = method === "pix" ? pixPayoutFeeCents(amountCents) : 0;
  const netCents = Math.max(0, amountCents - payoutFeeCents);

  const requestPayout = useMutation({
    mutationFn: async () => {
      const cents = amountCents;
      if (cents <= 0) throw new Error("Informe um valor válido.");
      if (netCents <= 0) {
        throw new Error("amount_below_minimum");
      }
      const { error } = await db.rpc("request_payout", { p_amount_cents: cents, p_method: method });
      if (error) throw new Error(error.message);
      return { cents, fee: payoutFeeCents, net: netCents, method };
    },
    onSuccess: ({ fee, net, method: usedMethod }) => {
      toast.success(
        usedMethod === "pix"
          ? `Saque de ${formatBRL(net)} solicitado (taxa Pix ${formatBRL(fee)})`
          : `Saque de ${formatBRL(net)} solicitado`,
      );
      setAmount("");
      void queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", user?.id] });
    },
    onError: (error) => {
      const message = error.message.includes("insufficient_balance")
        ? "Saldo insuficiente para este saque."
        : error.message.includes("amount_below_minimum")
          ? `O valor mínimo para saque com taxa Pix é ${formatBRL(PIX_PAYOUT_MIN_FEE_CENTS + 1)}.`
          : "Não foi possível solicitar o saque no momento. Tente novamente em instantes.";
      toast.error(message);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestPayout.mutate();
  }

  if (dashboardQuery.isLoading) return <LoadingBlock label="Carregando carteira..." />;
  if (dashboardQuery.error) return <DbError error={dashboardQuery.error} />;

  const data = dashboardQuery.data;
  if (!data?.seller) {
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow="Carteira"
          title="Saques"
          description="Solicite o saque do saldo disponível da sua loja."
        />
        <EmptyState
          title="Você ainda não é vendedor"
          description="Abra sua loja para receber vendas e solicitar saques com comissão fixa de 5,00%."
          icon={Wallet}
          action={{ label: "Abrir minha loja", to: "/seller" }}
        />
      </div>
    );
  }

  const available = data.balance?.available_cents ?? 0;
  const pending = data.balance?.pending_cents ?? 0;
  const withdrawn = data.balance?.total_withdrawn_cents ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Carteira"
        title="Saques"
        description="O saldo disponível é creditado após a entrega e pode ser sacado via PIX. Valores pendentes não são sacáveis."
        actions={
          <Button asChild variant="outline">
            <Link to="/seller">Voltar à loja</Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={Wallet} label="Disponível" value={formatBRL(available)} tone="primary" />
        <StatCard
          icon={Clock3}
          label="Pendente"
          value={formatBRL(pending)}
          hint="Em processamento"
        />
        <StatCard icon={Banknote} label="Total sacado" value={formatBRL(withdrawn)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
        <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-display text-lg font-semibold">Solicitar saque</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Informe o valor e sua chave Pix. O andamento fica logo abaixo.
          </p>
          <label className="mt-4 block">
            <span className="mb-1 block text-xs text-muted-foreground">Valor (R$)</span>
            <input
              inputMode="decimal"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0,00"
              className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-xs text-muted-foreground">Método</span>
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            >
              <option value="pix">PIX</option>
              <option value="bank_transfer">Transferência bancária</option>
            </select>
          </label>
          {amountCents > 0 && method === "pix" && (
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              Taxa Pix ({formatBpsPercent(PIX_PAYOUT_FEE_BPS)}, mínimo{" "}
              {formatBRL(PIX_PAYOUT_MIN_FEE_CENTS)}):{" "}
              <span className="font-semibold text-foreground">{formatBRL(payoutFeeCents)}</span> ·
              Você recebe: <span className="font-semibold text-primary">{formatBRL(netCents)}</span>
            </p>
          )}
          <Button
            type="submit"
            className="mt-4 w-full"
            disabled={
              requestPayout.isPending || available <= 0 || (amountCents > 0 && netCents <= 0)
            }
          >
            {requestPayout.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ArrowDownToLine className="size-4" />
            )}
            Solicitar saque
          </Button>
          {available <= 0 && (
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              Você ainda não possui saldo disponível.
            </p>
          )}
        </form>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-display text-lg font-semibold">Histórico de saques</h2>
          {data.payouts.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Nenhum saque solicitado até agora.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {data.payouts.map((payout) => (
                <li
                  key={payout.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold">{formatBRL(payout.amount_cents)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(payout.requested_at)} · {payout.method ?? "—"}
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
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
