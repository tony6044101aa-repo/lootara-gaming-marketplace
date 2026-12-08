/**
 * Commercial defaults mirrored by the database settings
 * (`platform_commission_bps` / `pix_payout_fee_bps`). The server-side RPCs are
 * the source of truth for money movement; these constants only drive labels
 * and previews in the UI.
 */
export const PLATFORM_COMMISSION_BPS = 500; // 5,00% por venda
export const PIX_PAYOUT_FEE_BPS = 299; // 2,99% por saque via Pix

export function formatBpsPercent(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(".", ",")}%`;
}

export function feeCentsFor(amountCents: number, bps: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  return Math.round((amountCents * bps) / 10_000);
}

export function parseBrlInputToCents(value: string): number {
  const cents = Math.round(Number(value.replace(",", ".")) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : 0;
}
