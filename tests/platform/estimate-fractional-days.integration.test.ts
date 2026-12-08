/**
 * A half-day line must not reach the database and fail.
 *
 * lib/line-item.ts advertises a fractional `days` to the model ("May be
 * fractional for half-day lines"), but EstimateLineItem.days is an Int column
 * and positiveDaysField rejects a fraction on every HTTP write path. The AI
 * path took the model at its word and handed 0.5 straight to the integer
 * column (lib/scope-estimate-generation.ts writes `days: li.days` out of the
 * validated tool input).
 *
 * That did not raise an error. The Prisma query engine coerces a fractional
 * Int argument by TRUNCATING toward zero before the value reaches Postgres.
 * Note that Postgres itself would have rounded, 0.5::int is 1, so the write
 * succeeded and quietly changed the money: a half-day color pass became zero
 * days and priced at $0 on a client-facing estimate. Silent truncation is
 * worse than a rejected write, because nothing surfaces it.
 *
 * The fold moves the fraction into `quantity`, a Float on both the column and
 * NormalizedLineItem, so the line total is identical to the cent and the
 * value that leaves the schema is always storable as-is.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  generatedLineItemSchema,
  normalizeEstimateLineDays,
  normalizeGeneratedLineItem,
  normalizeShootDays,
} from "../../lib/line-item";
import { startDatabase } from "./helpers/ephemeral-db";

const halfDayLine = {
  name: "Color grade",
  category: "COLOR",
  department: "Post",
  rateType: "DAY",
  unitRate: 1000,
  quantity: 1,
  days: 0.5,
  lineTotal: 500,
  notes: null,
};

describe("fractional days fold", () => {
  test("a half-day line leaves the schema with a storable whole day", () => {
    const parsed = generatedLineItemSchema.parse(halfDayLine);

    assert.equal(parsed.days, 1, "days must be a whole number the Int column can hold");
    assert.equal(parsed.quantity, 0.5, "the fraction moves into quantity");
    assert.ok(Number.isInteger(parsed.days));
  });

  test("the fold does not move a single cent", () => {
    const before = halfDayLine.unitRate * halfDayLine.quantity * halfDayLine.days;
    const parsed = generatedLineItemSchema.parse(halfDayLine);
    const after = parsed.unitRate * parsed.quantity * parsed.days;

    assert.equal(after, before);
    assert.equal(normalizeGeneratedLineItem(parsed).line.lineTotalCents, 50_000);
  });

  test("whole days and non-finite values pass through untouched", () => {
    assert.deepEqual(normalizeEstimateLineDays({ quantity: 3, days: 2 }), {
      quantity: 3,
      days: 2,
    });
    assert.deepEqual(normalizeEstimateLineDays({ quantity: Number.NaN, days: 0.5 }), {
      quantity: Number.NaN,
      days: 0.5,
    });
  });

  test("2.5 days folds without inflating or deleting the line", () => {
    const parsed = generatedLineItemSchema.parse({ ...halfDayLine, quantity: 2, days: 2.5 });

    assert.equal(parsed.days, 1);
    assert.equal(parsed.quantity, 5);
    assert.equal(parsed.unitRate * parsed.quantity * parsed.days, 1000 * 2 * 2.5);
  });

  test("shootDays rounds to the whole day its Int? column can hold", () => {
    // A partial day still occupies a day on a call sheet, so a positive
    // fraction never rounds away to zero.
    assert.equal(normalizeShootDays(0.5), 1);
    assert.equal(normalizeShootDays(0.2), 1);
    assert.equal(normalizeShootDays(1.5), 2);
    assert.equal(normalizeShootDays(3), 3);
  });
});

test("the folded line inserts into the integer days column", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "half-day", name: "Half Day" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Acme" },
    });
    const estimate = await prismaUnsafe.estimate.create({
      data: { tenantId: tenant.id, clientId: client.id, title: "Half day" },
    });

    const base = {
      tenantId: tenant.id,
      estimateId: estimate.id,
      name: "Color grade",
      category: "COLOR" as const,
      department: "Post",
      rateType: "DAY" as const,
      unitRateCents: 100_000,
      lineTotalCents: 50_000,
    };

    // The raw model value is exactly what used to reach this column. It does
    // not error: it silently truncates, and the line stops costing anything.
    const unfolded = await prismaUnsafe.estimateLineItem.create({
      data: { ...base, quantity: halfDayLine.quantity, days: halfDayLine.days },
    });

    assert.equal(unfolded.days, 0, "Prisma truncates a fractional Int toward zero");
    assert.equal(
      unfolded.unitRateCents * unfolded.quantity * unfolded.days,
      0,
      "the half-day line silently priced at $0: the money defect the fold prevents",
    );

    // The value the schema now produces survives the round trip intact.
    const parsed = generatedLineItemSchema.parse(halfDayLine);
    const stored = await prismaUnsafe.estimateLineItem.create({
      data: { ...base, quantity: parsed.quantity, days: parsed.days },
    });

    assert.equal(stored.days, 1);
    assert.equal(stored.quantity, 0.5);
    assert.equal(
      stored.unitRateCents * stored.quantity * stored.days,
      100_000 * 1 * 0.5,
      "the stored multipliers still price the half day exactly",
    );
  } finally {
    await db.stop();
  }
});
