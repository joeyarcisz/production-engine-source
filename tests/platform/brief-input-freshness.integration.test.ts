import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { buildWorkspaceAiMeta, parseMeta, scopeMeta, estimateMeta } from "../../lib/project-engine/ai-meta";
import { startDatabase } from "./helpers/ephemeral-db";

test("real brief PATCH stamps changed inputs only and preserves correction history and tenant isolation", async (t) => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "brief-patch-test-"));
  try {
    // Exercise the real route and database. Only the Next session boundary and
    // activity side effect are replaced; database tenant enforcement stays real.
    const compiled = await build({ entryPoints: [resolve("app/api/scope-engine/briefs/[id]/route.ts")],
      bundle: true, platform: "node", format: "esm", write: false,
      plugins: [{ name: "route-session-fixture", setup(builder) {
        builder.onResolve({ filter: /^@\/lib\/(admin-auth|route-tenant|activity|logger)$/ }, args => ({ path: args.path, namespace: "fixture" }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents:
          "export const authorizeRequest = async () => null; export const withTenantRoute = x => x; export const logActivity = async () => {}; export const logError = () => {};" }));
        builder.onResolve({ filter: /^@\/lib\/prisma$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
        builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: resolve("node_modules/@prisma/client/default.js"), external: true }));
        builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
        builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({ contents: "export const NextResponse = Response;" }));
      } }],
    });
    const modulePath = join(directory, "route.mjs");
    await writeFile(modulePath, compiled.outputFiles[0].text);
    const { PATCH } = await import(pathToFileURL(modulePath).href);
    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "input-freshness", name: "Synthetic studio" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "input-other", name: "Other studio" } });
    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const correctionAt = new Date("2026-09-12T00:00:00Z");
      const history = [{ notes: "Keep the interview indoors", at: correctionAt.toISOString() }];
      const brief = await prisma.brief.create({ data: { tenantId: tenant.id, clientId: client.id,
        title: "Synthetic intake", rawText: "One interview", market: "Austin", budgetHintCents: 100000,
        targetStartDate: new Date("2026-10-01T00:00:00Z"), scopeCorrectionAt: correctionAt,
        scopeCorrectionNotes: "Keep the interview indoors", scopeCorrectionHistory: history } });
      const patch = (body: object) => PATCH(new Request(`http://localhost/api/scope-engine/briefs/${brief.id}`, {
        method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: brief.id }) });
      const read = () => prisma.brief.findFirstOrThrow({ where: { id: brief.id } });
      assert.equal((await patch({ budgetHint: 1000, market: "Austin", targetStartDate: "2026-10-01" })).status, 200);
      assert.equal((await read()).inputsChangedAt, null, "normalized no-op must not stamp input edits");
      for (const body of [{ budgetHint: 1200.25 }, { market: "Dallas" }, { targetStartDate: "2026-10-02" }]) {
        const before = new Date();
        assert.equal((await patch(body)).status, 200);
        const saved = await read();
        assert.ok(saved.inputsChangedAt && saved.inputsChangedAt >= before);
        assert.deepEqual(saved.scopeCorrectionAt, correctionAt);
        assert.deepEqual(saved.scopeCorrectionHistory, history);
        assert.equal(saved.scopeCorrectionNotes, "Keep the interview indoors");
        const marker = saved.inputsChangedAt;
        assert.equal((await patch(body)).status, 200);
        assert.deepEqual((await read()).inputsChangedAt, marker, "repeat save leaves timestamp intact");
      }
      assert.equal((await read()).budgetHintCents, 120025);
      await withTenant({ tenantId: other.id }, async () => {
        const response = await patch({ market: "Forbidden" });
        assert.equal(response.status, 404);
      });
      assert.equal((await read()).market, "Dallas");
      await t.test("real model-to-scope-to-estimate completion stays fresh with persisted timestamps", async (generation) => {
        const packet = {
          title: "Synthetic generated intake", summary: "One camera operator for one day.",
          market: "Austin", projectType: "Production support", shootDays: 1, confidence: "high",
          assumptions: [{ text: "Client supplies the production package." }],
          exclusions: [{ text: "Editing and additional crew are excluded." }], risks: [],
          deliverableMatrix: { rows: [] },
          bidScenarios: [{ label: "B", title: "Camera operator", description: "One operator for one day.",
            estimateStub: { shootDays: 1, projectType: "Production support" } }],
        };
        const estimate = {
          title: "Synthetic camera operator", shootDays: 1, projectType: "Production support",
          market: "Austin", confidence: "high", warnings: [], assumptions: [],
          lineItems: [{ name: "Camera operator", category: "CREW", department: "Camera", rateType: "DAY",
            unitRate: 1000, quantity: 1, days: 1, lineTotal: 1000, notes: null,
            rateBasis: "Synthetic fixture rate assumption", sourceClass: "estimator_assumption" }],
        };
        const calls: string[] = [];
        generation.mock.method(globalThis, "fetch", async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
          const request = JSON.parse(String(init?.body));
          const toolName = request.tools?.[0]?.name;
          assert.ok(toolName === "generate_scope_packet" || toolName === "generate_estimate",
            "only controlled model tool calls may reach the synthetic transport");
          calls.push(toolName);
          return Response.json({
            content: [{ type: "tool-call", toolCallId: `synthetic-${calls.length}`, toolName,
              input: JSON.stringify(toolName === "generate_scope_packet" ? packet : estimate) }],
            finishReason: { unified: "tool-calls", raw: "tool_use" },
            usage: { inputTokens: { total: 10 }, outputTokens: { total: 10 } },
          });
        });
        const previousKey = process.env.AI_GATEWAY_API_KEY;
        process.env.AI_GATEWAY_API_KEY = "synthetic-test-key";
        try {
          const { runEstimateDraft } = await import("../../lib/project-engine/estimate-draft-run");
          const generatedBrief = await prisma.brief.create({ data: {
            tenantId: tenant.id, clientId: client.id, title: "Synthetic input title",
            rawText: "We are a hired vendor supplying only a camera operator for one day. Client handles production and all post.",
            status: "analyzing", parsedBriefAt: new Date(Date.now() - 1000),
          } });
          const result = await runEstimateDraft({ briefId: generatedBrief.id, user: {
            id: "synthetic-producer", email: "producer@example.test", name: "Producer",
            role: "admin", permissions: [], dashboardVariant: null, producerOsEnabled: true,
            tenantId: tenant.id, accessibleProjectIds: null,
          } });
          assert.deepEqual(calls, ["generate_scope_packet", "generate_estimate"]);
          const saved = await prisma.brief.findFirstOrThrow({ where: { id: generatedBrief.id },
            include: { scopeSnapshots: true, estimates: { include: { lineItems: true } }, bidScenarios: true } });
          assert.equal(saved.status, "ready");
          assert.equal(saved.title, packet.title, "real scope persistence writes its generated title");
          assert.equal(saved.inputsChangedAt, null);
          assert.equal(saved.scopeSnapshots.length, 1);
          assert.equal(saved.estimates.length, 1);
          const snapshot = saved.scopeSnapshots[0];
          const priced = saved.estimates[0];
          assert.equal(priced.id, result.estimateId);
          assert.equal(saved.bidScenarios[0].estimateId, priced.id);
          assert.ok(priced.lineItems.length > 0 && priced.totalCents > 0);
          assert.ok(saved.parsedBriefAt! < snapshot.createdAt);
          assert.ok(snapshot.createdAt < priced.createdAt);
          assert.ok(priced.createdAt < saved.updatedAt, "real completion happens after estimate persistence");
          // Negative control: the old page mapping falsely marks these actual
          // persisted outputs stale. No fabricated completion timestamp.
          assert.equal(parseMeta(saved.parsedBriefAt, saved.updatedAt).isStale, true);
          assert.equal(scopeMeta(snapshot.createdAt, saved.updatedAt, saved.scopeCorrectionAt).isStale, true);
          assert.equal(estimateMeta(priced.createdAt, snapshot.createdAt, saved.updatedAt).isStale, true);
          const actual = buildWorkspaceAiMeta({
            parsedBriefAt: saved.parsedBriefAt, inputsChangedAt: saved.inputsChangedAt,
            scopeCorrectionAt: saved.scopeCorrectionAt, snapshotCreatedAt: snapshot.createdAt,
            estimateCreatedAt: priced.createdAt,
          });
          for (const [section, meta] of Object.entries(actual)) {
            assert.equal(meta.isStale, false, `${section} must remain fresh after actual generation completion`);
          }
        } finally {
          if (previousKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
          else process.env.AI_GATEWAY_API_KEY = previousKey;
        }
      });

    });
  } finally {
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
