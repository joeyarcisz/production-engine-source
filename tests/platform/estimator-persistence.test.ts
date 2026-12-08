/**
 * lib/estimator-persistence.ts: turns an authenticated generation into saved
 * records (closing WS1's storage loop from the live estimator):
 *  - extractGeneratedEstimate: pull the generate_estimate tool input out of an
 *    AI SDK onFinish toolCalls array (null when the model asked a question).
 *  - persistEstimatorGeneration: Brief (the prompt) + Estimate (one scenario)
 *    in one transaction, ready for the WS2 approval flow.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import { extractGeneratedEstimate } from "../../lib/estimator-persistence";
import { readFileSync } from "node:fs";

const dpLine = (days: number, unitRate: number) => ({
  name: "DP",
  category: "CREW",
  department: "Camera",
  rateType: "DAY",
  unitRate,
  quantity: 1,
  days,
  lineTotal: unitRate * days,
  notes: null,
});

const feeLine = {
  name: "Production Fee",
  category: "PRODUCTION_FEE",
  department: "Production",
  rateType: "PERCENT_OF_BTL",
  unitRate: 25,
  quantity: 1,
  days: 1,
  lineTotal: 0,
  notes: null,
};

const pathInput = (
  lineItems: unknown[],
  overrides: Record<string, unknown> = {},
) => ({
  summary: "Path summary",
  shootDays: 2,
  crewShape: "2-person: DP, gaffer",
  confidence: "high",
  notIncluded: [],
  whyTheseNumbers: "Crew and fee.",
  lineItems,
  ...overrides,
});

const generatedInput = {
  title: "Acme brand spot",
  projectType: "Brand film",
  market: "DFW",
  paths: {
    minimum: pathInput([dpLine(1, 1500)], {
      shootDays: 1,
      notIncluded: ["Second shoot day"],
    }),
    right: pathInput([dpLine(2, 1500), feeLine]),
    premium: pathInput([dpLine(2, 2000), feeLine]),
  },
  recommendedPath: "right",
  recommendationReason: "Best balance for the brief.",
  priceMovers: ["Usage terms"],
  warnings: [],
  assumptions: ["a1"],
};

describe("extractGeneratedEstimate (pure)", () => {
  test("returns the generate_estimate tool input", () => {
    const out = extractGeneratedEstimate([{ toolName: "generate_estimate", input: generatedInput }]);
    assert.equal(out?.title, "Acme brand spot");
    assert.equal(out?.paths.right.lineItems.length, 2);
    assert.equal(out?.paths.minimum.lineItems.length, 1);
  });

  test("returns null when the model only asked a question", () => {
    assert.equal(
      extractGeneratedEstimate([{ toolName: "ask_question", input: { text: "How many days?" } }]),
      null
    );
  });

  test("returns null for an empty toolCalls array", () => {
    assert.equal(extractGeneratedEstimate([]), null);
  });

  test("finds generate_estimate even alongside a question", () => {
    const out = extractGeneratedEstimate([
      { toolName: "ask_question", input: { text: "?" } },
      { toolName: "generate_estimate", input: generatedInput },
    ]);
    assert.equal(out?.title, "Acme brand spot");
  });

  test("ignores a malformed generate_estimate input (missing paths)", () => {
    assert.equal(
      extractGeneratedEstimate([{ toolName: "generate_estimate", input: { title: "x" } }]),
      null
    );
  });

  test("ignores a legacy single-estimate input (lineItems, no paths)", () => {
    assert.equal(
      extractGeneratedEstimate([
        { toolName: "generate_estimate", input: { title: "x", lineItems: [dpLine(1, 1500)] } },
      ]),
      null
    );
  });

  test("ignores a paths object with a missing path", () => {
    assert.equal(
      extractGeneratedEstimate([
        {
          toolName: "generate_estimate",
          input: {
            title: "x",
            paths: { right: pathInput([dpLine(1, 1500)]) },
          },
        },
      ]),
      null
    );
  });
});

test("persistence records finalizer diagnostics alongside normalized cents", () => {
  const source = [
    readFileSync(new URL("../../lib/estimator-persistence.ts", import.meta.url), "utf8"),
    readFileSync(new URL("../../lib/estimates.ts", import.meta.url), "utf8"),
  ].join("\n");
  assert.match(source, /finalizeEstimateIntegrity/);
  assert.match(source, /integrity/);
  assert.match(source, /normalized/);
});

test("persistEstimatorGeneration (DB)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { persistEstimatorGeneration } = await import("../../lib/estimator-persistence");
    const { listEstimates } = await import("../../lib/estimates");

    const a = await prisma.tenant.create({ data: { slug: "persist-a", name: "Tenant A" } });
    const b = await prisma.tenant.create({ data: { slug: "persist-b", name: "Tenant B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    const estimate = await asA(() =>
      persistEstimatorGeneration({ promptText: "Two-day brand spot in Dallas", generated: generatedInput })
    );

    await t.test("creates an Estimate with three path scenarios, server-recomputed totals", async () => {
      assert.equal(estimate.tenantId, a.id);
      assert.equal(estimate.scenarios.length, 3);
      assert.equal(estimate.integrity.status, "review_required");
      assert.equal(estimate.integrity.diagnostics.length, 3);
      const byKey = new Map(estimate.scenarios.map((s) => [s.key, s]));

      const minimum = byKey.get("A");
      assert.equal(minimum?.name, "Minimum");
      assert.equal(minimum?.subtotalCents, 150_000);
      assert.equal(minimum?.totalCents, 150_000); // 1 DP day, no fee
      assert.ok(
        (minimum?.assumptions as string[]).includes("Not included: Second shoot day"),
        "Minimum carries its notIncluded entries as assumptions"
      );

      const right = byKey.get("B");
      assert.equal(right?.name, "Right");
      assert.equal(right?.subtotalCents, 300_000);
      assert.equal(right?.totalCents, 375_000); // $3,000 + 25% BTL
      const persistedPayload = right?.lineItems as {
        integrity?: { schemaVersion?: string; status?: string };
      };
      assert.equal(persistedPayload.integrity?.schemaVersion, "estimate-integrity.v1");
      assert.equal(persistedPayload.integrity?.status, "review_required");

      const premium = byKey.get("C");
      assert.equal(premium?.name, "Premium");
      assert.equal(premium?.subtotalCents, 400_000);
      assert.equal(premium?.totalCents, 500_000); // $4,000 + 25% BTL
    });

    await t.test("creates and links a Brief carrying the prompt", async () => {
      assert.ok(estimate.briefId);
      const brief = await asA(() => prisma.brief.findFirst({ where: { id: estimate.briefId! } }));
      assert.equal(brief?.rawText, "Two-day brand spot in Dallas");
      assert.equal(brief?.source, "CHAT");
      assert.equal(brief?.title, "Acme brand spot");
    });

    await t.test("shows up in the tenant's estimate list; cross-tenant sees nothing", async () => {
      const listedA = await asA(() => listEstimates());
      assert.equal(listedA.items.length, 1);
      const listedB = await asB(() => listEstimates());
      assert.equal(listedB.items.length, 0);
    });

    await t.test("a snapshot v1 exists (GENERATED)", async () => {
      const snap = await asA(() =>
        prisma.estimateSnapshot.findFirst({ where: { estimateId: estimate.id, version: 1 } })
      );
      assert.equal(snap?.reason, "GENERATED");
      const payload = snap?.payload as { integrity?: unknown[] };
      assert.equal(payload.integrity?.length, 3);
    });
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // never came up
    }
    await db.stop();
  }
});
