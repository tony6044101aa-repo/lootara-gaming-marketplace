/**
 * Commercial defaults mirrored by the database settings
 * (`platform_commission_bps` / `pix_payout_fee_bps`). The server-side RPCs are
 * the source of truth for money movement; these constants only drive labels
 * and previews in the UI.
 */
export const PLATFORM_COMMISSION_BPS = 500; // 5,00% por venda
export const PIX_PAYOUT_FEE_BPS = 299; // 2,99% por saque via Pix
export const PIX_PAYOUT_MIN_FEE_CENTS = 100; // piso de R$ 1,00 por saque via Pix

export function formatBpsPercent(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(".", ",")}%`;
}

export function feeCentsFor(amountCents: number, bps: number, minCents = 0): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  const percentFee = Math.round((amountCents * bps) / 10_000);
  return Math.max(percentFee, Math.max(0, Math.round(minCents)));
}

/** Pix payout fee: 2,99% with a R$ 1,00 minimum (never above the amount itself). */
export function pixPayoutFeeCents(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  return Math.min(
    feeCentsFor(amountCents, PIX_PAYOUT_FEE_BPS, PIX_PAYOUT_MIN_FEE_CENTS),
    amountCents,
  );
}

export function parseBrlInputToCents(value: string): number {
  const cents = Math.round(Number(value.replace(",", ".")) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : 0;
}
