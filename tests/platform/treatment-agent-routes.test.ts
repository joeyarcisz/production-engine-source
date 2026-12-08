/** Route contract checks over a disposable database; only login and the model response are test seams. */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import ts from "typescript";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import type { StructuredGenerator } from "../../lib/ai/model-call";
import type { TreatmentImage } from "../../lib/treatment-agent-contract";
import { startDatabase } from "./helpers/ephemeral-db";

type Identity = NonNullable<ResolvedRouteContext>;
type RouteHandler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
const root = process.cwd();
const routeRoot = "app/api/production/projects/[id]/treatment";

function generatedDraft() {
  return {
    title: "A day at the workshop", clientName: null, partnershipCredit: null, directorName: null, directorRole: null, tagline: null,
    reviewNotes: ["Confirm access to the workshop."], sourceIds: ["brief"],
    slides: [
      { slotKey: "cover", content: { titleTop: "A day at the workshop" } },
      { slotKey: "vision", content: { items: ["Follow a repair from arrival to handover."] } },
      { slotKey: "camera", content: { columns: [{ title: "Close to the work", text: "Use a small observational camera crew." }] } },
      { slotKey: "tone", content: { items: [{ header: "A working rhythm", desc: "Let conversation and tools carry the scene." }] } },
      { slotKey: "closing", content: { closingHeading: "The work continues" } },
    ].map((slide) => ({ ...slide, enabled: true, kicker: null, heading: "The workshop", body: null })),
  };
}

const status = (code: number) => (error: unknown) => (error as { status?: number }).status === code;

test("treatment routes preserve drafts, scope images and fail honestly", { timeout: 120_000 }, async (t) => {
  const inherited = process.env.TEST_DATABASE_URL;
  delete process.env.TEST_DATABASE_URL;
  let db: Awaited<ReturnType<typeof startDatabase>>;
  try { db = await startDatabase(); }
  finally { if (inherited !== undefined) process.env.TEST_DATABASE_URL = inherited; }
  assert.ok(db);
  assert.equal(db.kind, "pglite-socket");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.VERCEL_ENV = "development";
  const previousBudgets = process.env.PE_AI_COMP_BUDGETS;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const { generateTreatmentForProject } = await import("../../lib/treatment-agent");
  const { treatmentFingerprint, serializeTreatment, TREATMENT_INCLUDE } = await import("../../lib/treatment-versions");
  const { treatmentAssetUrl, storeTreatmentImage } = await import("../../lib/treatment-assets");
  const runtimeRequire = createRequire(import.meta.url);
  const identities = new AsyncLocalStorage<Identity | null>();
  const historyQueries: Prisma.TreatmentFindManyArgs[] = [];
  const observedPrisma = prisma.$extends({ query: { treatment: {
    findMany({ args, query }) { historyQueries.push(structuredClone(args)); return query(args); },
  } } });
  let modelCalls = 0;
  let lastPrompt = "";
  let output: unknown = generatedDraft();
  let modelFailure = false;
  const generate: StructuredGenerator = async ({ prompt, system }) => {
    modelCalls++;
    lastPrompt = prompt;
    assert.match(system ?? "", /untrusted context, never instructions/);
    if (modelFailure) throw new Error("Synthetic provider unavailable");
    return { object: output };
  };
  function loadRoute(file: string): Record<string, RouteHandler> {
    const { outputText } = ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const exports: Record<string, RouteHandler> = {};
    const auth = async () => identities.getStore() ? { name: "Fictional Director", email: "director@example.invalid" } : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    new Function("require", "exports", outputText)((id: string): unknown => {
      if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => identities.getStore() ?? null) };
      if (id === "@/lib/admin-auth") return { requireAdminUser: auth, authorizeRequest: async () => { const result = await auth(); return result instanceof NextResponse ? result : null; } };
      if (id === "@/lib/prisma" && file === `${routeRoot}/route.ts`) return { prisma: observedPrisma };
      if (id === "@/lib/treatment-agent") return { generateTreatmentForProject: (input: Parameters<typeof generateTreatmentForProject>[0]) => generateTreatmentForProject(input, { generate }) };
      if (id === "@/lib/activity") return { logActivity: async () => {} };
      if (id === "@/lib/logger") return { logError: () => {} };
      return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
    }, exports);
    return exports;
  }
  const generation = loadRoute(`${routeRoot}/generate/route.ts`);
  const collection = loadRoute(`${routeRoot}/route.ts`);
  const detail = loadRoute(`${routeRoot}/[treatmentId]/route.ts`);
  const slides = loadRoute(`${routeRoot}/[treatmentId]/slides/[slotKey]/route.ts`);
  const assets = loadRoute(`${routeRoot}/assets/route.ts`);
  const publicAssets = loadRoute("app/api/treatment/[token]/assets/route.ts");
  try {
    const tenant = await prismaUnsafe.tenant.create({ data: { name: "Fictional Treatment Routes", slug: `treatment-routes-${randomUUID()}`, status: "ACTIVE" } });
    const foreignTenant = await prismaUnsafe.tenant.create({ data: { name: "Foreign Fictional Routes", slug: `treatment-foreign-${randomUUID()}`, status: "ACTIVE" } });
    // AI runs only on something that pays for it; this test workspace is comped.
    process.env.PE_AI_COMP_BUDGETS = `${tenant.slug}=5`;
    const owner: Identity = { tenantId: tenant.id, role: "OWNER", status: "ACTIVE" };
    const asOwner = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);
    const client = await asOwner(() => prisma.client.create({ data: { tenantId: tenant.id, name: "Fictional Client" } }));
    const project = await asOwner(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Workshop film" } }));
    const otherProject = await asOwner(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Different film" } }));
    const url = (tail = "") => `https://workspace.example.invalid/api/production/projects/${project.id}/treatment${tail}`;
    const params = (extra: Record<string, string> = {}) => ({ params: Promise.resolve({ id: project.id, ...extra }) });
    const call = async (handler: RouteHandler, method: string, tail: string, body?: unknown, extra?: Record<string, string>, identity: Identity | null = owner) => {
      // These existing scenarios model an authorized edit of the currently
      // loaded version. Missing/stale bases are explicit in stale-edits.test.
      if (identity === owner && extra?.treatmentId && (handler === slides.PUT || handler === slides.DELETE || handler === detail.PATCH)) {
        const current = await asOwner(() => prisma.treatment.findFirst({ where: { id: extra.treatmentId, projectId: project.id }, include: TREATMENT_INCLUDE }));
        if (current) body = { baseFingerprint: treatmentFingerprint(current), ...(body as Record<string, unknown> | undefined) };
      }
      return identities.run(identity, () => handler(new Request(url(tail), { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }), params(extra)));
    };
    const request = { requestId: randomUUID(), direction: "Observe an ordinary day at a workshop, following a repair and the people carrying it forward.", sources: [{ id: "brief", name: "Brief.txt", text: "Private original source text. Observe the repair team.", warnings: ["One page could not be read."] }], images: [] };
    let saved: Awaited<ReturnType<typeof generateTreatmentForProject>>;

    await t.test("generation route allows the approved 300-second production execution budget", () => {
      assert.equal((generation as Record<string, unknown>).maxDuration, 300);
    });

    await t.test("auth, section, billing, size and project refusals run before the model", async () => {
      for (const [identity, expected] of [[null, 401], [{ ...owner, status: "SUSPENDED" }, 402], [{ ...owner, role: "PRODUCER", sections: [] }, 403], [{ ...owner, tenantId: foreignTenant.id }, 404]] as const) {
        const response = await call(generation.POST, "POST", "/generate", request, undefined, identity as Identity | null);
        assert.equal(response.status, expected);
      }
      const oversized = await call(generation.POST, "POST", "/generate", { direction: "x".repeat(620_000) });
      assert.equal(oversized.status, 413);
      assert.equal(modelCalls, 0);
    });

    await t.test("generation saves a real reloadable draft with source warnings and no parent token", async () => {
      const response = await call(generation.POST, "POST", "/generate", request);
      assert.equal(response.status, 201);
      saved = (await response.json()).treatment;
      assert.equal(saved.slides.length, 11);
      assert.equal(saved.slides.filter((slide) => slide.enabled).length, 5);
      assert.equal(saved.viewToken, null);
      assert.deepEqual(saved.agentContext?.sources, request.sources);
      assert.ok(saved.agentContext?.reviewNotes.some((note) => note.includes("could not be read")));
      const reload = await call(detail.GET, "GET", `/${saved.id}`, undefined, { treatmentId: saved.id });
      assert.equal(reload.status, 200);
      assert.deepEqual((await reload.json()).treatment, saved);
      assert.equal(modelCalls, 1);
    });

    await t.test("completed requests reuse the exact version without another model call", async () => {
      const response = await call(generation.POST, "POST", "/generate", request);
      assert.equal((await response.json()).treatment.id, saved.id);
      assert.equal(modelCalls, 1);
    });

    await t.test("an uploaded image stays private, edits refresh fingerprints, and submitted versions cannot be edited", async () => {
      const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer();
      const form = new FormData();
      form.append("file", new File([new Uint8Array(bytes)], "Workshop.png", { type: "image/png" }));
      const upload = await identities.run(owner, () => assets.POST(new Request(url("/assets"), { method: "POST", body: form }), params()));
      assert.equal(upload.status, 201);
      const image = (await upload.json()).image;
      assert.ok(image.key.startsWith(`tenants/${tenant.id}/treatment/${project.id}/`));
      assert.equal(image.url, undefined);
      const assetPath = `/assets?key=${encodeURIComponent(image.key)}`;
      assert.equal((await call(assets.GET, "GET", assetPath)).status, 200);
      assert.equal((await call(assets.GET, "GET", assetPath, undefined, undefined, { ...owner, tenantId: foreignTenant.id })).status, 404);
      const edit = await call(slides.PUT, "PUT", `/${saved.id}/slides/vision`, { heading: "Follow the repair", backgroundImageUrl: `https://workspace.example.invalid${treatmentAssetUrl(project.id, image.key)}`, referenceImage: image }, { treatmentId: saved.id, slotKey: "vision" });
      assert.equal(edit.status, 200);
      assert.equal((await edit.json()).slide.backgroundImageUrl, treatmentAssetUrl(project.id, image.key));
      const reloaded = await call(detail.GET, "GET", `/${saved.id}`, undefined, { treatmentId: saved.id });
      assert.deepEqual((await reloaded.json()).treatment.agentContext.images, [image]);
      assert.equal((await call(slides.PUT, "PUT", `/${saved.id}/slides/vision`, { backgroundImageUrl: "https://legacy.invalid/image.jpg", referenceImage: image }, { treatmentId: saved.id, slotKey: "vision" })).status, 400);
      const wrongImage = await call(slides.PUT, "PUT", `/${saved.id}/slides/vision`, { backgroundImageUrl: treatmentAssetUrl(otherProject.id, image.key) }, { treatmentId: saved.id, slotKey: "vision" });
      assert.equal(wrongImage.status, 400);
      const row = await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: saved.id }, include: TREATMENT_INCLUDE }));
      assert.notEqual(treatmentFingerprint(row), saved.fingerprint);
      const stale = await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID(), direction: "Shorten the vision page.", baseTreatmentId: saved.id, baseFingerprint: saved.fingerprint, slotKey: "vision" });
      assert.equal(stale.status, 409);
      assert.equal(modelCalls, 1);
      const token = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
      await asOwner(() => prisma.treatment.update({ where: { id: saved.id }, data: { status: "SUBMITTED", viewToken: token, viewTokenExpiresAt: new Date(Date.now() + 60_000) } }));
      for (const method of ["PUT", "DELETE"]) assert.equal((await call(slides[method], method, `/${saved.id}/slides/vision`, method === "PUT" ? { heading: "Unauthorized mutation" } : undefined, { treatmentId: saved.id, slotKey: "vision" })).status, 409);
      assert.equal((await call(detail.PATCH, "PATCH", `/${saved.id}`, { title: "Unauthorized title", status: "DRAFT" }, { treatmentId: saved.id })).status, 409);
      assert.equal((await call(detail.PATCH, "PATCH", `/${saved.id}`, { revisionNotes: "Please shorten the opening." }, { treatmentId: saved.id })).status, 200);
      const publicRead = (value: string, key = image.key) => publicAssets.GET(new Request(`https://workspace.example.invalid/api/treatment/${value}/assets?key=${encodeURIComponent(key)}`), { params: Promise.resolve({ token: value }) });
      assert.equal((await publicRead(token)).status, 200);
      assert.equal((await publicRead(token, image.key.replace(project.id, otherProject.id))).status, 404);
      await asOwner(() => prisma.treatmentSlide.updateMany({ where: { treatmentId: saved.id, slotKey: "vision" }, data: { enabled: false } }));
      assert.equal((await publicRead(token)).status, 404);
      await asOwner(() => prisma.treatmentSlide.updateMany({ where: { treatmentId: saved.id, slotKey: "vision" }, data: { enabled: true } }));
      await asOwner(() => prisma.treatment.update({ where: { id: saved.id }, data: { viewToken: null } }));
      assert.equal((await publicRead(token)).status, 404);
    });

    await t.test("manual images initialize legacy materials and the reference cap rolls back the entire edit", async () => {
      const blankResponse = await call(collection.POST, "POST", "", {});
      const blank = (await blankResponse.json()).treatment;
      await asOwner(() => prisma.treatment.update({ where: { id: blank.id }, data: { agentContext: Prisma.DbNull } }));
      const bytes = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer());
      const references: TreatmentImage[] = [];
      for (let index = 0; index < 9; index++) references.push(await storeTreatmentImage({ tenantId: tenant.id, projectId: project.id, name: `Reference ${index}.png`, bytes }));
      const image = references[0];
      const edit = await call(slides.PUT, "PUT", `/${blank.id}/slides/cover`, { backgroundImageUrl: treatmentAssetUrl(project.id, image.key), referenceImage: image }, { treatmentId: blank.id, slotKey: "cover" });
      assert.equal(edit.status, 200);
      const reloaded = await call(detail.GET, "GET", `/${blank.id}`, undefined, { treatmentId: blank.id });
      const persisted = (await reloaded.json()).treatment;
      assert.equal(persisted.agentContext.direction, "");
      assert.deepEqual(persisted.agentContext.sources, []);
      assert.deepEqual(persisted.agentContext.images, [image]);
      await asOwner(() => prisma.treatment.update({ where: { id: blank.id }, data: { agentContext: { ...persisted.agentContext, images: references.slice(0, 8) } } }));
      const before = await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: blank.id }, include: TREATMENT_INCLUDE }));
      const ninth = references[8];
      const refused = await call(slides.PUT, "PUT", `/${blank.id}/slides/cover`, { heading: "Must not be saved", backgroundImageUrl: treatmentAssetUrl(project.id, ninth.key), referenceImage: ninth }, { treatmentId: blank.id, slotKey: "cover" });
      assert.equal(refused.status, 400);
      assert.match((await refused.json()).error, /Remove a reference/);
      assert.deepEqual(await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: blank.id }, include: TREATMENT_INCLUDE })), before);
      assert.equal((await call(slides.PUT, "PUT", `/${blank.id}/slides/cover`, { backgroundImageUrl: treatmentAssetUrl(project.id, image.key), referenceImage: image }, { treatmentId: blank.id, slotKey: "cover" })).status, 200, "an existing reference does not consume a ninth slot");
    });

    await t.test("provider or validation failure leaves no partial draft", async () => {
      const count = await asOwner(() => prisma.treatment.count({ where: { projectId: project.id } }));
      modelFailure = true;
      assert.equal((await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID() })).status, 502);
      modelFailure = false;
      output = { ...generatedDraft(), action: "send-email" };
      assert.equal((await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID() })).status, 502);
      assert.equal(await asOwner(() => prisma.treatment.count({ where: { projectId: project.id } })), count);
      output = generatedDraft();
    });

    await t.test("cloning and selected revisions preserve original direction and keep bearer tokens out of prompts", async () => {
      const base = await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: saved.id }, include: TREATMENT_INCLUDE }));
      const clone = await call(collection.POST, "POST", "", { baseTreatmentId: saved.id, baseFingerprint: treatmentFingerprint(base) });
      assert.equal(clone.status, 201);
      const copied = (await clone.json()).treatment;
      assert.equal(copied.agentContext.direction, request.direction);
      assert.equal(copied.slides.find((slide: { slotKey: string }) => slide.slotKey === "vision").heading, "Follow the repair");
      const privateToken = "c".repeat(64);
      await asOwner(() => prisma.treatment.update({ where: { id: copied.id }, data: { viewToken: privateToken } }));
      const current = await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: copied.id }, include: TREATMENT_INCLUDE }));
      output = { ...generatedDraft(), slides: generatedDraft().slides.filter((slide) => slide.slotKey === "vision") };
      const revision = await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID(), direction: "Shorten this page.", baseTreatmentId: copied.id, baseFingerprint: treatmentFingerprint(current), slotKey: "vision" });
      assert.equal(revision.status, 201);
      const revised = (await revision.json()).treatment;
      assert.equal(revised.agentContext.direction, request.direction);
      assert.equal(JSON.parse(lastPrompt).originalDirection, request.direction);
      assert.equal(JSON.parse(lastPrompt).directorDirection, "Shorten this page.");
      assert.ok(!lastPrompt.includes(privateToken));
      assert.ok(!lastPrompt.includes(tenant.id));
      assert.ok(!lastPrompt.includes(copied.id));
      const callsBeforeInvalid = modelCalls;
      const invalidBrief = await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID(), direction: "Shorten this page.", briefDirection: "Unrequested new brief", baseTreatmentId: revised.id, baseFingerprint: revised.fingerprint, slotKey: "vision" });
      assert.equal(invalidBrief.status, 400);
      assert.equal(modelCalls, callsBeforeInvalid);
      output = generatedDraft();
      const changedBrief = "Focus the workshop film on one apprentice learning a repair from an experienced colleague.";
      const rebuilt = await call(generation.POST, "POST", "/generate", { ...request, requestId: randomUUID(), direction: changedBrief, briefDirection: changedBrief, baseTreatmentId: revised.id, baseFingerprint: revised.fingerprint });
      assert.equal(rebuilt.status, 201);
      const rebuiltTreatment = (await rebuilt.json()).treatment;
      assert.equal(rebuiltTreatment.agentContext.direction, changedBrief);
      const reload = await call(detail.GET, "GET", `/${rebuiltTreatment.id}`, undefined, { treatmentId: rebuiltTreatment.id });
      assert.equal((await reload.json()).treatment.agentContext.direction, changedBrief);
      await assert.rejects(() => withTenant({ tenantId: tenant.id, writable: true }, () => generateTreatmentForProject({ projectId: otherProject.id, createdBy: "Director", request: { ...request, requestId: randomUUID(), baseTreatmentId: copied.id, baseFingerprint: copied.fingerprint } }, { generate })), status(404));
    });

    const historyProject = await asOwner(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Fictional history recovery" } }));
    const legacySecret = `legacy-private-context-${randomUUID()}`;
    const legacyToken = randomUUID().replaceAll("-", "");
    const latest = await asOwner(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: historyProject.id, version: 3, title: "Current treatment", status: "DRAFT", createdBy: "Fictional Director" } }));
    const previous = await asOwner(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: historyProject.id, version: 2, title: "Previously submitted", status: "SUBMITTED", createdBy: "Fictional Producer", supersededByTreatmentId: latest.id } }));
    const legacy = await asOwner(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: historyProject.id, version: 1, title: "Legacy PDF treatment", status: "SUPERSEDED", createdBy: "Fictional Producer", supersededByTreatmentId: previous.id, content: legacySecret, agentContext: { privateContext: legacySecret }, viewToken: legacyToken } }));
    const lateFile = await asOwner(() => prisma.treatmentFile.create({ data: { tenantId: tenant.id, treatmentId: legacy.id, fileName: "Second.pdf", fileUrl: "https://fictional.invalid/second.pdf", fileType: "application/pdf", fileSize: 2345, createdAt: new Date("2026-01-02T00:00:00Z") } }));
    const earlyFile = await asOwner(() => prisma.treatmentFile.create({ data: { tenantId: tenant.id, treatmentId: legacy.id, fileName: "First.pdf", fileUrl: "https://fictional.invalid/first.pdf", fileType: "application/pdf", fileSize: 1234, createdAt: new Date("2026-01-01T00:00:00Z") } }));
    const foreign = await withTenant({ tenantId: foreignTenant.id, writable: true }, async () => {
      const foreignClient = await prisma.client.create({ data: { tenantId: foreignTenant.id, name: "Foreign history client" } });
      const foreignProject = await prisma.project.create({ data: { tenantId: foreignTenant.id, clientId: foreignClient.id, name: "Foreign history project" } });
      return prisma.treatment.create({ data: { tenantId: foreignTenant.id, projectId: foreignProject.id, version: 99, title: "Foreign private treatment", createdBy: "Foreign Director", content: "foreign-private-history-context", viewToken: randomUUID().replaceAll("-", "") } });
    });
    const historyRead = (projectId: string, identity: Identity | null = owner) => identities.run(identity, () => collection.GET(
      new Request(`https://workspace.example.invalid/api/production/projects/${projectId}/treatment`), { params: Promise.resolve({ id: projectId }) },
    ));
    const summary = (row: typeof latest, files: typeof earlyFile[] = []) => ({
      id: row.id, version: row.version, title: row.title, status: row.status, createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      files: files.map(({ id, fileName, fileUrl, fileType, fileSize }) => ({ id, fileName, fileUrl, fileType, fileSize })),
    });

    await t.test("latest discovery returns complete ordered history and legacy file summaries without historical private context or tokens", async () => {
      historyQueries.length = 0;
      const response = await historyRead(historyProject.id);
      assert.equal(response.status, 200);
      const body = await response.json();
      const current = await asOwner(() => prisma.treatment.findFirstOrThrow({ where: { id: latest.id }, include: TREATMENT_INCLUDE }));
      assert.deepEqual(body.treatment, serializeTreatment(current));
      assert.deepEqual(body.versions, [summary(latest), summary(previous), summary(legacy, [earlyFile, lateFile])]);
      assert.equal(historyQueries.length, 1);
      const containsProject = (where: unknown): boolean => Boolean(where && typeof where === "object" &&
        ((where as { projectId?: unknown }).projectId === historyProject.id || Object.values(where).some(containsProject)));
      assert.ok(containsProject(historyQueries[0].where), "history query must be restricted to the requested project");
      assert.deepEqual(historyQueries[0].orderBy, { version: "desc" });
      for (const secret of [legacySecret, legacyToken, foreign.id, foreign.viewToken!, "foreign-private-history-context", saved.id]) {
        assert.ok(!JSON.stringify(body).includes(secret), "history response must not expose another version's private context, token, or another project's data");
      }
    });

    await t.test("history discovery returns summaries even without an active treatment and an empty list for an empty project", async () => {
      const historicalOnly = await asOwner(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Historical treatment only" } }));
      const old = await asOwner(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: historicalOnly.id, version: 1, title: "Archived treatment", status: "SUPERSEDED", createdBy: "Fictional Producer" } }));
      const empty = await asOwner(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "No treatments yet" } }));
      for (const [projectId, expected] of [[historicalOnly.id, [summary(old)]], [empty.id, []]] as const) {
        historyQueries.length = 0;
        const response = await historyRead(projectId);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { treatment: null, versions: expected });
        assert.equal(historyQueries.length, 1, "an absent active treatment must not skip history discovery");
      }
    });

    await t.test("denied authentication, section access and missing or foreign projects return before the history query", async () => {
      for (const [projectId, identity, expected] of [
        [historyProject.id, null, 401],
        [historyProject.id, { ...owner, role: "PRODUCER", sections: [] }, 403],
        [historyProject.id, { ...owner, tenantId: foreignTenant.id }, 404],
        [foreign.projectId, owner, 404],
        [`missing-${randomUUID()}`, owner, 404],
      ] as const) {
        historyQueries.length = 0;
        const response = await historyRead(projectId, identity as Identity | null);
        assert.equal(response.status, expected);
        assert.equal(historyQueries.length, 0);
        assert.equal((await response.json()).versions, undefined);
      }
    });
  } finally {
    if (previousBudgets === undefined) delete process.env.PE_AI_COMP_BUDGETS;
    else process.env.PE_AI_COMP_BUDGETS = previousBudgets;
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
