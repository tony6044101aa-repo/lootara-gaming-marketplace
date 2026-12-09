import { AlertTriangle, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Compact requirements notice shown when buying Robux by username.
 * Collapsed by default; the limits table and 2SV steps expand on demand.
 */
export function RobuxRequirementsNotice({ className }: { className?: string }) {
  return (
    <details
      className={cn(
        "group rounded-xl border border-amber-300/25 bg-amber-300/5 text-xs",
        className,
      )}
    >
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2.5 font-medium text-amber-200 [&::-webkit-details-marker]:hidden">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span className="flex-1">
          Comprando Robux pelo nome de usuário? Sua conta Roblox precisa ter 18+ anos, e-mail
          verificado e respeitar os limites de recebimento.
        </span>
        <ChevronDown className="mt-0.5 size-3.5 shrink-0 transition group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-amber-300/15 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">
        <p>
          Acima de <strong className="text-foreground">500 Robux</strong>, ative a verificação em
          duas etapas (2SV) e verifique o e-mail da conta.
        </p>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-lg border border-border bg-surface/60 p-2">
            <p className="font-semibold text-foreground">Sem 2SV</p>
            <p>500 Robux/dia</p>
            <p>1.000 Robux/mês</p>
          </div>
          <div className="rounded-lg border border-primary/25 bg-primary/5 p-2">
            <p className="font-semibold text-primary">Com 2SV</p>
            <p>5.000 Robux/dia</p>
            <p>10.000 Robux/mês</p>
          </div>
        </div>
        <div>
          <p className="font-semibold text-foreground">Como ativar a 2SV</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            <li>Abra o app Roblox e entre na sua conta.</li>
            <li>Toque em “Mais” → Configurações → Segurança.</li>
            <li>Verifique o e-mail da conta, se ainda não estiver verificado.</li>
            <li>Ative a verificação em duas etapas (e-mail ou autenticador).</li>
            <li>Siga as instruções na tela.</li>
          </ol>
        </div>
      </div>
    </details>
  );
}
