import { describe, expect, it } from "vitest";

import {
  feeCentsFor,
  PIX_PAYOUT_FEE_BPS,
  PIX_PAYOUT_MIN_FEE_CENTS,
  pixPayoutFeeCents,
} from "@/lib/fees";

describe("pixPayoutFeeCents", () => {
  it("applies the R$ 1,00 minimum when 2,99% is lower", () => {
    expect(PIX_PAYOUT_MIN_FEE_CENTS).toBe(100);
    expect(pixPayoutFeeCents(3000)).toBe(100);
  });

  it("keeps 2,99% when it is above the minimum", () => {
    expect(pixPayoutFeeCents(10000)).toBe(299);
    expect(pixPayoutFeeCents(20000)).toBe(598);
  });

  it("never charges more than the withdrawn amount", () => {
    expect(pixPayoutFeeCents(100)).toBe(100);
    expect(pixPayoutFeeCents(50)).toBe(50);
    expect(pixPayoutFeeCents(0)).toBe(0);
  });
});

describe("feeCentsFor", () => {
  it("keeps the default behavior without a minimum", () => {
    expect(feeCentsFor(10000, PIX_PAYOUT_FEE_BPS)).toBe(299);
    expect(feeCentsFor(10000, PIX_PAYOUT_FEE_BPS, 1000)).toBe(1000);
  });
});
