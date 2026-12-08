/**
 * Live progress events for the paste-or-upload intake pipeline
 * (lib/intake/pipeline.ts runIntakeToScope, contract in lib/intake/progress.ts).
 * Fixtures are copied from tests/platform/intake-pipeline.integration.test.ts
 * (kept minimal, not imported, so each test file stays independent).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { startDatabase } from "./helpers/ephemeral-db";
import type { StructuredGenerator } from "../../lib/ai/model-call";
import type { IntakeProgressEvent, IntakeProgressStage } from "../../lib/intake/progress";

const parsedBriefObject = {
  title: "Mural reveal coverage",
  summary: "Terrible one-line brief",
  clientName: null,
  projectType: "Event coverage",
  market: null,
  shootDays: 1,
  deliverables: ["Raw media handoff"],
  budgetHintCents: 4000000,
  budgetRangeMinCents: null,
  budgetRangeMaxCents: null,
  softAssumptions: ["Single-camera coverage assumed"],
  openQuestions: ["Is a drone required?"],
  completeness: "sparse",
};

const generatedEstimateObject = {
  title: "Mural reveal coverage",
  shootDays: 1,
  projectType: "Event coverage",
  market: "DFW",
  confidence: "medium",
  lineItems: [
    {
      name: "Director/DP",
      category: "CREW",
      department: "Production",
      rateType: "DAY",
      unitRate: 1200,
      quantity: 1,
      days: 1,
      lineTotal: 1200,
      notes: null,
      rateBasis: "DFW crew-rate reference",
      sourceClass: "official_rate_reference",
      confidence: "high",
    },
    {
      name: "Production Assistant",
      category: "CREW",
      department: "Production",
      rateType: "DAY",
      unitRate: 250,
      quantity: 1,
      days: 1,
      lineTotal: 250,
      notes: null,
      rateBasis: "DFW crew-rate reference",
      sourceClass: "official_rate_reference",
      confidence: "medium",
    },
  ],
  warnings: ["No dedicated sound mixer in budget"],
  assumptions: ["Board audio feed available"],
};
const EXPECTED_TOTAL_CENTS = 145000; // (1200 + 250) dollars, server-recomputed

const parseGen: StructuredGenerator = async () => ({ object: parsedBriefObject });
const estimateGen: StructuredGenerator = async () => ({ object: generatedEstimateObject });

test("route.ts wires the NDJSON progress relay", () => {
  const routeSource = fs.readFileSync(
    path.join(__dirname, "../../app/api/app/intake/route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("INTAKE_NDJSON_MIME"));
  assert.ok(routeSource.includes("encodeIntakeProgressLine"));
});

test("intake progress events", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { stageIntakePaste } = await import("../../lib/intake/persistence");
    const { runIntakeToScope } = await import("../../lib/intake/pipeline");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "pipe-progress", name: "Progress" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);

    const events: IntakeProgressEvent[] = [];
    const { staging } = await asA(() => stageIntakePaste({ text: "video for mural thing, maybe $40k" }));
    const result = await asA(() =>
      runIntakeToScope(staging.id, {
        parseBriefGenerate: parseGen,
        estimateGenerate: estimateGen,
        onProgress: (event) => events.push(event),
      })
    );
    assert.equal(result.status, "READY");

    const stageOrder = events
      .filter((e): e is Extract<IntakeProgressEvent, { kind: "stage" }> => e.kind === "stage")
      .map((e) => e.stage);
    const expectedStages: IntakeProgressStage[] = [
      "staged",
      "detecting",
      "extracting",
      "parsing",
      "pricing",
      "saving",
    ];
    let cursor = -1;
    for (const stage of expectedStages) {
      const idx = stageOrder.indexOf(stage, cursor + 1);
      assert.ok(idx > cursor, `expected stage "${stage}" after index ${cursor}, got order ${stageOrder.join(",")}`);
      cursor = idx;
    }

    const parsed = events.find((e) => e.kind === "parsed");
    assert.ok(parsed && parsed.kind === "parsed");
    assert.equal((parsed as Extract<IntakeProgressEvent, { kind: "parsed" }>).title, "Mural reveal coverage");

    const priced = events.find((e) => e.kind === "priced");
    assert.ok(priced && priced.kind === "priced");
    const pricedEvent = priced as Extract<IntakeProgressEvent, { kind: "priced" }>;
    assert.equal(pricedEvent.baseDollars, EXPECTED_TOTAL_CENTS / 100);
    assert.equal(pricedEvent.lineItemCount, 2);
  } finally {
    await db.stop();
  }
});
