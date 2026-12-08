/**
 * The crew directory stores money in cents; every reader of the directory
 * list (the roster's "+ From CRM" picker, the call sheet's crew picker, the
 * document creator's rate prefill) reads `dayRate` and `kitFee` in dollars,
 * the donor's column names. The list route returned the raw rows, so those
 * readers saw `undefined`, and a crew member added from the directory landed
 * on the roster with no rate, no budget line when booked, and no rate in the
 * deal memo. This is the one place the cents columns become dollar keys for
 * the list; the cents keys stay on the row for readers that want them.
 */
export function withCrewRateAliases<
  T extends {
    dayRateCents?: number | null;
    kitFeeCents?: number | null;
    dayRateLowCents?: number | null;
    dayRateHighCents?: number | null;
  },
>(row: T): T & {
  dayRate: number | null;
  kitFee: number | null;
  dayRateLow: number | null;
  dayRateHigh: number | null;
} {
  const dollars = (cents: number | null | undefined) => (cents == null ? null : cents / 100);
  return {
    ...row,
    dayRate: dollars(row.dayRateCents),
    kitFee: dollars(row.kitFeeCents),
    dayRateLow: dollars(row.dayRateLowCents),
    dayRateHigh: dollars(row.dayRateHighCents),
  };
}
