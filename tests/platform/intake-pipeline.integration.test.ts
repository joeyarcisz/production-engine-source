/**
 * The intake → scope pipeline end to end (Phase 5 wire), on an ephemeral DB
 * with injected model generators (no live gateway). Proves the acceptance
 * criteria:
 *  - paste-only works; NUMBERS APPEAR FIRST (low/base/high + confidence +
 *    soft assumptions) even for a terrible brief; open questions never block;
 *  - the scope packet's money is server-computed integer cents (base equals
 *    the persisted scenario total, bands are monotone);
 *  - budget anchors parse into Brief cents columns;
 *  - staging is consumed exactly once (idempotent re-entry, second consume
 *    throws);
 *  - a quarantined upload degrades to MANUAL_REVIEW with receipts, no
 *    estimate row, no fabricated numbers;
 *  - generation failure (schema exhausted) degrades to MANUAL_REVIEW;
 *  - regeneration appends v2 READY and supersedes v1 (stale marker + forward
 *    FK), history preserved.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import type { StructuredGenerator } from "../../lib/ai/model-call";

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
const EXPECTED_TOTAL_CENTS = 145000; // (1200 + 250) dollars → server-recomputed

const parseGen: StructuredGenerator = async () => ({ object: parsedBriefObject });
const estimateGen: StructuredGenerator = async () => ({ object: generatedEstimateObject });
const failingGen: StructuredGenerator = async () => ({ object: { totally: "wrong" } });

test("intake → scope pipeline", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { stageIntakePaste, stageIntakeUpload, consumeStaging, StagingAlreadyConsumedError } =
      await import("../../lib/intake/persistence");
    const { runIntakeToScope, regenerateScope } = await import("../../lib/intake/pipeline");
    const { scopePacketSchema } = await import("../../lib/intake/schemas");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "pipe-a", name: "A" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    const overrides = { parseBriefGenerate: parseGen, estimateGenerate: estimateGen };

    let firstBriefId = "";
    let pasteStagingId = "";

    await t.test("paste → numbers first (terrible brief still yields low/base/high)", async () => {
      const { staging } = await asA(() => stageIntakePaste({ text: "video for mural thing, maybe $40k" }));
      pasteStagingId = staging.id;
      const result = await asA(() => runIntakeToScope(staging.id, overrides));
      firstBriefId = result.briefId;

      assert.equal(result.status, "READY");
      assert.equal(result.href, `/app/estimator/scope/${result.briefId}`);
      assert.equal(result.snapshotVersion, 1);

      const snapshot = await asA(() => prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } }));
      const payload = snapshot!.payload as { packet: unknown; openQuestions: string[] };
      const packet = scopePacketSchema.parse(payload.packet);

      // Server-computed integer cents: base equals the persisted scenario total.
      assert.equal(packet.baseCents, EXPECTED_TOTAL_CENTS);
      assert.ok(packet.lowCents <= packet.baseCents && packet.baseCents <= packet.highCents);
      assert.ok(Number.isInteger(packet.lowCents) && Number.isInteger(packet.highCents));

      // Real confidence + soft assumptions; open questions recorded, not blocking.
      assert.ok(packet.confidence.percent > 0 && packet.confidence.percent <= 100);
      assert.ok(packet.confidence.signals.length >= 4);
      assert.ok(packet.softAssumptions.length > 0);
      assert.deepEqual(payload.openQuestions, ["Is a drone required?"]);

      const scenario = await asA(() =>
        prisma.estimateScenario.findFirst({ where: { estimateId: packet.provenance!.estimateId! } })
      );
      assert.equal(scenario!.totalCents, EXPECTED_TOTAL_CENTS);
    });

    await t.test("budget anchors + source persist on the brief", async () => {
      const brief = await asA(() => prisma.brief.findFirst({ where: { id: firstBriefId } }));
      assert.equal(brief!.source, "INTAKE");
      assert.equal(brief!.budgetHintCents, 4000000);
    });

    await t.test("staging is consumed exactly once (idempotent + guarded)", async () => {
      const staging = await asA(() => prisma.intakeStaging.findFirst({ where: { id: pasteStagingId } }));
      assert.equal(staging!.consumedByBriefId, firstBriefId);
      assert.ok(staging!.consumedAt);

      // Re-entering the pipeline with a consumed staging is idempotent.
      const rerun = await asA(() => runIntakeToScope(pasteStagingId, overrides));
      assert.equal(rerun.briefId, firstBriefId);

      // A raw second consume fails closed.
      await assert.rejects(
        asA(() => consumeStaging({ stagingId: pasteStagingId, briefId: "other" })),
        StagingAlreadyConsumedError
      );
    });

    await t.test("regeneration appends v2 and supersedes v1 (history kept)", async () => {
      const result = await asA(() => regenerateScope(firstBriefId, overrides));
      assert.equal(result.snapshotVersion, 2);
      assert.equal(result.status, "READY");

      const all = await asA(() =>
        prisma.scopeSnapshot.findMany({ where: { briefId: firstBriefId }, orderBy: { version: "asc" } })
      );
      assert.equal(all.length, 2);
      assert.equal(all[0].status, "SUPERSEDED");
      assert.equal(all[0].supersededById, all[1].id);
      assert.equal(all[1].status, "READY");
    });

    let quarantineBriefId = "";
    let quarantineStagingId = "";

    await t.test("a quarantined upload degrades to MANUAL_REVIEW with receipts", async () => {
      const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0, 0, 0]);
      const { staging, manifest } = await asA(() =>
        stageIntakeUpload({ bytes: elf, filename: "payload.bin", declaredMime: "application/pdf" })
      );
      quarantineStagingId = staging.id;
      assert.equal(manifest.route, "QUARANTINE");
      assert.equal(staging.route, "QUARANTINE");

      const result = await asA(() => runIntakeToScope(staging.id, overrides));
      quarantineBriefId = result.briefId;
      assert.equal(result.status, "MANUAL_REVIEW");

      const snapshot = await asA(() => prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } }));
      assert.equal(snapshot!.status, "MANUAL_REVIEW");
      const payload = snapshot!.payload as { reason: string; warnings: string[] };
      assert.equal(payload.reason, "extraction");
      assert.ok(payload.warnings.length > 0);

      // No estimate row, no fabricated numbers; the run is recorded honestly.
      assert.equal(await asA(() => prisma.estimate.count({ where: { briefId: result.briefId } })), 0);
      const run = await asA(() => prisma.intakeExtractionRun.findFirst({ where: { stagingId: staging.id } }));
      assert.equal(run!.status, "MANUAL_REVIEW");
      assert.equal(run!.converter, "none");
    });

    await t.test("regenerating an extraction-degraded brief re-extracts, never fabricates", async () => {
      // The staged bytes are still quarantined, so regenerate must re-run
      // extraction (a NEW append-only run) and stay MANUAL_REVIEW: it must
      // NOT feed the placeholder body to generation and mint READY numbers.
      const result = await asA(() => regenerateScope(quarantineBriefId, overrides));
      assert.equal(result.status, "MANUAL_REVIEW");
      assert.equal(result.snapshotVersion, 2);

      const runs = await asA(() =>
        prisma.intakeExtractionRun.findMany({ where: { stagingId: quarantineStagingId } })
      );
      assert.equal(runs.length, 2);
      assert.equal(await asA(() => prisma.estimate.count({ where: { briefId: quarantineBriefId } })), 0);

      const all = await asA(() =>
        prisma.scopeSnapshot.findMany({ where: { briefId: quarantineBriefId }, orderBy: { version: "asc" } })
      );
      assert.equal(all[0].status, "SUPERSEDED");
      assert.equal(all[1].status, "MANUAL_REVIEW");
    });

    await t.test("idempotent re-entry reports the brief's REAL status, not fake READY", async () => {
      const rerun = await asA(() => runIntakeToScope(quarantineStagingId, overrides));
      assert.equal(rerun.briefId, quarantineBriefId);
      assert.equal(rerun.status, "MANUAL_REVIEW");
      assert.equal(rerun.snapshotVersion, 2);
      assert.notEqual(rerun.snapshotId, "");
    });

    await t.test("a schema-valid but negative-total generation fails closed to manual review", async () => {
      // A discount line larger than the charges: passes the line-item schema,
      // server-computes a NEGATIVE total. The packet validation must degrade
      // to MANUAL_REVIEW (routable receipt), never strand the brief.
      const negativeGen: StructuredGenerator = async () => ({
        object: {
          ...generatedEstimateObject,
          lineItems: [
            ...generatedEstimateObject.lineItems,
            {
              name: "Client discount",
              category: "PRE_PRO",
              department: "Production",
              rateType: "FLAT",
              unitRate: -5000,
              quantity: 1,
              days: 1,
              lineTotal: -5000,
              notes: null,
              rateBasis: "Explicit client discount",
              sourceClass: "curated_bid_strategy",
              confidence: "high",
            },
          ],
        },
      });
      const { staging } = await asA(() => stageIntakePaste({ text: "discount-heavy brief" }));
      const result = await asA(() =>
        runIntakeToScope(staging.id, { parseBriefGenerate: parseGen, estimateGenerate: negativeGen })
      );
      assert.equal(result.status, "MANUAL_REVIEW");
      const snapshot = await asA(() => prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } }));
      const payload = snapshot!.payload as { reason: string; warnings: string[] };
      assert.equal(payload.reason, "scope-packet");
      assert.match(payload.warnings.join(" "), /invalid scope packet/i);
      // The brief still resolves to a routable snapshot (the module contract).
      assert.ok(result.href.endsWith(result.briefId));
    });

    await t.test("unresolved estimate integrity persists evidence but never produces READY", async () => {
      const ungroundedGen: StructuredGenerator = async () => ({
        object: {
          ...generatedEstimateObject,
          lineItems: generatedEstimateObject.lineItems.map((line) => ({
            name: line.name,
            category: line.category,
            department: line.department,
            rateType: line.rateType,
            unitRate: line.unitRate,
            quantity: line.quantity,
            days: line.days,
            lineTotal: line.lineTotal,
            notes: line.notes,
          })),
        },
      });
      const { staging } = await asA(() => stageIntakePaste({ text: "ungrounded estimate brief" }));
      const result = await asA(() =>
        runIntakeToScope(staging.id, { parseBriefGenerate: parseGen, estimateGenerate: ungroundedGen })
      );
      assert.equal(result.status, "MANUAL_REVIEW");

      const snapshot = await asA(() =>
        prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } })
      );
      const payload = snapshot!.payload as {
        reason: string;
        estimateId: string;
        estimateIntegrity: { status: string; diagnostics: unknown[] };
      };
      assert.equal(payload.reason, "estimate-integrity");
      assert.equal(payload.estimateIntegrity.status, "review_required");
      assert.equal(payload.estimateIntegrity.diagnostics.length, 1);
      assert.equal(
        await asA(() => prisma.estimate.count({ where: { id: payload.estimateId } })),
        1,
      );
    });

    await t.test("generation failure degrades to MANUAL_REVIEW (no invented numbers)", async () => {
      const { staging } = await asA(() => stageIntakePaste({ text: "another messy brief" }));
      const result = await asA(() =>
        runIntakeToScope(staging.id, { parseBriefGenerate: parseGen, estimateGenerate: failingGen })
      );
      assert.equal(result.status, "MANUAL_REVIEW");
      const snapshot = await asA(() => prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } }));
      const payload = snapshot!.payload as { reason: string; diagnostics: { attempts: number } | null };
      assert.equal(payload.reason, "generation");
      assert.ok(payload.diagnostics && payload.diagnostics.attempts >= 2);
      assert.equal(await asA(() => prisma.estimate.count({ where: { briefId: result.briefId } })), 0);
    });

    await t.test("extraction runs are append-only across the whole pipeline", async () => {
      const runs = await asA(() => prisma.intakeExtractionRun.findMany());
      // paste (1) + quarantine (1) + quarantine re-extract (1) +
      // negative-gen paste (1) + integrity-review paste (1) + failing-gen paste (1);
      // READY-regeneration adds none.
      assert.equal(runs.length, 6);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
