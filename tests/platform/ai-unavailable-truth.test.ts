/**
 * "AI is down" must reach the person looking at the screen, and it must not
 * be dressed up as a fault in their brief.
 *
 * Two distinct defects live here:
 *
 *  1. Non-streaming AI routes turned AI Gateway credit exhaustion into a
 *     generic 500 / "try again". lib/ai-stream-error.ts already classified it
 *     for the STREAMING routes; the routes that generate before they open a
 *     stream never consulted it.
 *
 *  2. Worse: intake and document extraction swallow every model failure by
 *     design (fail-open persistence: the record must stay routable). So a
 *     zero-credit run returned a 200 carrying copy that blamed the producer's
 *     documents for being thin. A wrong-looking success is worse than a
 *     visible error. What changes is only the TEXT and one boolean; nothing
 *     starts throwing and nothing stops persisting.
 *
 * NO MODEL CALL HAPPENS HERE. The extractor's single model call and the
 * pipeline's two structured calls are all injected.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  AI_CAPACITY_PAUSED_MESSAGE,
  isCreditsExhaustedMessage,
} from "../../lib/ai-stream-error";
import {
  INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY,
  runDocumentIntakeExtraction,
  type ExtractedDocumentArtifact,
} from "../../lib/intake-document-extraction";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

/** The exact phrase the AI Gateway rejects zero-balance requests with. */
const creditError = () =>
  new Error(
    "AI Gateway request failed: customer does not have a positive credit balance",
  );

// ─────────────────────────────────────────────────────────────
// 1. The non-streaming routes consult the shared classifier
// ─────────────────────────────────────────────────────────────

/**
 * Audience discipline, not decoration. The operator message names the vendor
 * and the balance; that belongs only on admin-authenticated routes. Anything
 * a tenant or an anonymous visitor can reach gets the message that says the
 * pause is on our side without exposing Production Engine's billing state.
 */
const ROUTE_AUDIENCES: [string, "operator" | "tenant"][] = [
  ["app/api/app/intake/route.ts", "tenant"],
  ["app/api/app/intake/[briefId]/regenerate/route.ts", "tenant"],
  ["app/api/scope-engine/briefs/[id]/parse/route.ts", "operator"],
  ["app/api/scope-engine/briefs/[id]/estimate-draft/route.ts", "operator"],
  ["app/api/scope-engine/briefs/[id]/scope-packet/route.ts", "operator"],
  [
    "app/api/scope-engine/briefs/[id]/scenarios/[scenarioId]/generate-estimate/route.ts",
    "operator",
  ],
  ["app/api/scope-engine/intake-documents/extract/route.ts", "operator"],
  ["app/api/production/projects/[id]/scripts/generate/route.ts", "operator"],
  [
    "app/api/production/projects/[id]/scripts/[scriptId]/extract/route.ts",
    "operator",
  ],
];

test("every non-streaming AI route classifies credit exhaustion for its own audience", () => {
  for (const [rel, audience] of ROUTE_AUDIENCES) {
    const source = read(rel);
    assert.match(
      source,
      /import \{ creditExhaustionResponse \} from "@\/lib\/ai-stream-error"/,
      `${rel} must use the shared classifier, not its own string match.`,
    );
    assert.match(
      source,
      new RegExp(`creditExhaustionResponse\\(error, "${audience}"\\)`),
      `${rel} is a ${audience}-facing route and must use the ${audience} message.`,
    );
    const wrongAudience = audience === "operator" ? "tenant" : "operator";
    assert.doesNotMatch(
      source,
      new RegExp(`creditExhaustionResponse\\(error, "${wrongAudience}"\\)`),
      `${rel} must not mix audiences.`,
    );
  }
});

test("the tenant message never leaks the vendor or the balance", () => {
  assert.doesNotMatch(AI_CAPACITY_PAUSED_MESSAGE, /gateway|credit balance/i);
  assert.ok(isCreditsExhaustedMessage(AI_CAPACITY_PAUSED_MESSAGE));
});

// ─────────────────────────────────────────────────────────────
// 2. Document extraction says the AI never ran
// ─────────────────────────────────────────────────────────────

const DOC_TEXT = [
  "Client: Northwind Studios",
  "Project: Two-day brand film in Austin, delivery in six weeks.",
  "Primary contact: Sam Ortiz, sam@northwind.example",
].join("\n");

function document(): ExtractedDocumentArtifact {
  return {
    id: "doc-1",
    filename: "brief.txt",
    mimeType: "text/plain",
    sizeBytes: DOC_TEXT.length,
    sourceHash: "hash-1",
    text: DOC_TEXT,
    tables: [],
    sections: [],
    qualityWarnings: [],
    extractionStatus: "extracted",
    metadata: {},
    observations: [],
  };
}

test("a zero-credit extraction says the AI never read the documents", async () => {
  let calls = 0;
  const result = await runDocumentIntakeExtraction({
    documents: [document()],
    currentFields: {},
    generate: async () => {
      calls += 1;
      throw creditError();
    },
  });

  // One attempt, not two: a retry buys the same rejection.
  assert.equal(calls, 1, "a paused model must not be asked a second time");
  assert.equal(result.aiUnavailable, true);
  assert.equal(result.usedModel, false);
  assert.equal(result.output.summary, INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY);
  assert.ok(
    isCreditsExhaustedMessage(result.output.summary),
    "the client renders this summary verbatim only if the shared matcher sees it",
  );
  assert.match(
    result.output.summary,
    /nothing you typed was lost/i,
    "the producer must be told their files survived",
  );
  assert.doesNotMatch(
    result.output.summary,
    /reliable enough to auto-fill/i,
    "that copy blames the producer's documents for our outage",
  );
});

test("an ordinary model failure is still an ordinary model failure", async () => {
  let calls = 0;
  const result = await runDocumentIntakeExtraction({
    documents: [document()],
    currentFields: {},
    generate: async () => {
      calls += 1;
      throw new Error("upstream timed out");
    },
  });

  assert.equal(calls, 2, "a transient failure still gets its repair pass");
  assert.equal(result.aiUnavailable, false);
  assert.notEqual(result.output.summary, INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY);
  assert.deepEqual(result.validationErrors, ["upstream timed out"]);
});

test("the intake page writes no outage copy of its own", () => {
  const source = read("app/app/project-engine/new/page.tsx");

  // The defect this guards is copy that blames the producer's documents for
  // our outage. The page used to carry a notice line that could say it, and
  // needed a branch preferring the extractor's honest summary over it. The
  // page carries no notice line now, so the blaming sentence has nowhere to
  // live: what it must not do is grow a new one.
  assert.doesNotMatch(source, /reliable enough to auto-fill/i);
  assert.doesNotMatch(source, /\bAI is (?:down|unavailable)\b/i);

  // What it does instead, which is the honest surface: it hands the
  // extractor's own per-document verdict straight through.
  assert.match(source, /setDocumentIssues\(/);
});

// ─────────────────────────────────────────────────────────────
// 3. The pipeline persists the signal, and the read surface leads with it
// ─────────────────────────────────────────────────────────────

test("the scope read page leads with 'AI did not run' when the payload says so", () => {
  const source = read("app/app/estimator/scope/[briefId]/page.tsx");
  assert.match(source, /function parseAiUnavailable/);
  assert.match(source, /aiUnavailable \?\? *$|aiUnavailable/m);
  assert.match(
    source,
    /There is nothing to fix in your source/,
    "the manual-review copy tells producers to fix their file; that is a lie when we never read it",
  );
});

test("intake persists an AI-never-ran read without inventing numbers", async (t) => {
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
    const { stageIntakePaste } = await import("../../lib/intake/persistence");
    const { runIntakeToScope } = await import("../../lib/intake/pipeline");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "ai-down", name: "AI Down" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    // Both structured calls are rejected at zero balance, which is exactly
    // what the gateway does.
    const paused = async () => {
      throw creditError();
    };

    const { staging } = await asTenant(() =>
      stageIntakePaste({ text: "brand film, two days, austin, maybe 60k" }),
    );
    const result = await asTenant(() =>
      runIntakeToScope(staging.id, {
        parseBriefGenerate: paused,
        estimateGenerate: paused,
      }),
    );

    // Fail-open persistence is preserved: the record exists and is routable.
    assert.ok(result.briefId);
    assert.equal(result.href, `/app/estimator/scope/${result.briefId}`);
    assert.equal(result.status, "MANUAL_REVIEW", "no fabricated numbers");

    const snapshot = await asTenant(() =>
      prisma.scopeSnapshot.findFirst({ where: { id: result.snapshotId } }),
    );
    const payload = snapshot!.payload as {
      reason: string;
      aiUnavailable?: boolean;
      warnings: string[];
    };

    // `reason` stays the MECHANICAL cause (regenerateScope routes on it);
    // `aiUnavailable` is the separate honesty signal the surfaces read.
    assert.equal(payload.reason, "generation");
    assert.equal(payload.aiUnavailable, true);
    assert.ok(
      payload.warnings.some((line) => isCreditsExhaustedMessage(line)),
      "the persisted warning must name the real cause",
    );
    assert.ok(
      !payload.warnings.some((line) => /schema validation/i.test(line)),
      "schema-validation copy reads as 'the model considered your brief and gave up'",
    );

    const estimates = await asTenant(() => prisma.estimate.count());
    assert.equal(estimates, 0, "an unread brief must not produce an estimate row");
  } finally {
    await db.stop();
  }
});
