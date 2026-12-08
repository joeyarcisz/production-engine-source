import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { commandCardForecastCents } from "../../lib/daily-command-card";

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("daily command forecast uses actual cents when present and canonical estimated cents otherwise", () => {
  const result = commandCardForecastCents([
    {
      unitRateCents: 10_000,
      quantity: 2,
      days: 3,
      overtimeRateCents: 1_500,
      overtimeHours: 2,
      markupBps: 1_000,
      actualCents: null,
    },
    {
      unitRateCents: 90_000,
      quantity: 1,
      days: 1,
      overtimeRateCents: 0,
      overtimeHours: 0,
      markupBps: 0,
      actualCents: 42_125,
    },
  ]);
  // First line: (60,000 + 6,000) + 10% = 72,600; second uses actual exactly.
  assert.equal(result, 114_725);
});

test("command state loader consumes landed Money and Resources models instead of neutral placeholders", async () => {
  const source = await read("lib/production-intelligence/load-project-command-state.ts");
  for (const delegate of [
    "projectEquipment", "projectLocation", "permit", "cOIRecord",
    "projectBudget", "vendorQuote", "vendorCommitment", "hold", "booking",
    "archiveRecord", "clientInvoice",
  ]) {
    assert.match(source, new RegExp(`prisma\\.${delegate}\\.`));
  }
  assert.doesNotMatch(source, /projectEquipment:\s*\[\]/);
  assert.doesNotMatch(source, /projectLocations:\s*\[\]/);
  assert.doesNotMatch(source, /projectBudget:\s*null/);
  assert.match(source, /unitRateCents \/ 100/);
  assert.match(source, /markupBps \/ 100/);
  assert.match(source, /subtotalCents \/ 100/);
});

test("daily command card reads real ledger, overage, and budget data in cents", async () => {
  const source = await read("lib/daily-command-card.ts");
  assert.match(source, /prisma\.overageRequest\.count/);
  assert.match(source, /prisma\.commitmentLedgerEntry\.aggregate/);
  assert.match(source, /_sum: \{ amountCents: true \}/);
  assert.match(source, /prisma\.projectBudget\.findFirst/);
  assert.match(source, /todaysSpendCents/);
  assert.match(source, /efcVarianceCents/);
  assert.doesNotMatch(source, /const openOverages: number = 0/);
  assert.doesNotMatch(source, /const todaysSpend: number = 0/);
});
