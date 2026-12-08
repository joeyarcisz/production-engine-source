/**
 * Frozen T11 acceptance gate. The treatment service and installed AI SDK both
 * run unchanged; only the provider transport and external infrastructure are
 * isolated. These checks supplement, never replace, the original contract gate.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import * as ai from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { createGateway } from "@ai-sdk/gateway";
import type { LanguageModelV3CallOptions, LanguageModelV3GenerateResult } from "@ai-sdk/provider";
import ts from "typescript";
import * as contract from "../../lib/treatment-agent-contract";
import { ModelCallError, runStructuredModelCall } from "../../lib/ai/model-call";

const slots = ["cover", "opportunity", "vision", "camera", "tests-1", "tests-2", "tone", "production", "crew", "location", "closing"] as const;
const references = { sourceIds: ["fictional-brief"], imageIds: [] };

function validDraft(): contract.TreatmentAgentDraft {
  const contents: Record<typeof slots[number], Record<string, unknown>> = {
    cover: { titleTop: "A small light", titleAccent: "outside", titleBottom: "A fictional product film", primaryTagline: "An ordinary evening", secondaryTagline: "A proposed visual approach" },
    opportunity: { stats: [{ num: "1", label: "Proposed studio day" }] },
    vision: { items: ["Let a hand demonstrate the warm, dimmable light."], tagline: "Keep each action clear." },
    camera: { columns: [{ title: "Hands and texture", text: "Stay close enough to see the handle unfold." }], experience: { title: "Proposed approach", text: "Use simple, deliberate frames." } },
    "tests-1": { items: [{ header: "Dimming", tagline: "A supplied feature", desc: "Show the light changing in one clear shot." }], safetyNote: "No durability claims were supplied." },
    "tests-2": { items: [{ header: "USB-C charging", tagline: "A supplied feature", desc: "Show the charging connector without an invented charge-time claim." }], safetyNote: "Confirm the demonstrated product before filming." },
    tone: { items: [{ header: "Quiet and tactile", tagline: "Human scale", desc: "Let the sound of hands and materials lead." }], safetyNote: "Keep the depiction practical." },
    production: { prep: [{ title: "Product review", date: "Proposed", desc: "Confirm the three supplied features with the client." }], shoot: [{ title: "Studio demonstration", date: "To be confirmed", desc: "Film the handle, dimmer and charging connector." }], safetyNote: "Crew, studio and dates remain unconfirmed." },
    crew: { columns: [{ title: "Proposed small crew", text: "Confirm the camera and lighting roles after the shot plan." }], experience: { title: "Crew approach", text: "No named crew or credentials are claimed." } },
    location: { columns: [{ title: "Proposed studio", text: "Choose a controllable space after the visual approach is approved." }] },
    closing: { closingHeading: "A small light", closingHeadingLine2: "A clear demonstration" },
  };
  return {
    title: "A small light outside", clientName: "Fictional Lantern Company", partnershipCredit: null,
    directorName: null, directorRole: null, tagline: "An ordinary evening", sourceIds: references.sourceIds,
    reviewNotes: ["fictional-brief supplies the product features. Dates, studio and crew remain proposed."],
    slides: slots.map((slotKey) => ({ slotKey, enabled: true, kicker: null, heading: "A small light outside", body: null, content: contents[slotKey] })),
  };
}

type SavedInput = { draft: contract.TreatmentAgentDraft; agentContext: contract.TreatmentAgentContext; baseTreatmentId?: string; baseFingerprint?: string; slotKey?: string };
type Responder = (input: { attempt: number; prompt: string; saveCount: number; call: LanguageModelV3CallOptions }) => string;
const imageFixture = {
  id: "00000000-0000-4000-8000-000000000019", name: "Fictional mood reference.png",
  key: "tenants/fictional-tenant/treatment/fictional-project/00000000-0000-4000-8000-000000000019.png",
};
const imageUrl = `/api/production/projects/fictional-project/treatment/assets?key=${encodeURIComponent(imageFixture.key)}`;
const imageBytes = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=", "base64"));
const inheritedText = ["INHERITED_TITLE_POISON", "INHERITED_TAGLINE_POISON", "INHERITED_LEGACY_POISON", "INHERITED_HEADING_POISON", "INHERITED_KICKER_POISON", "INHERITED_BODY_POISON", "INHERITED_CONTENT_POISON"];
const baseFingerprint = "f".repeat(64);

function existingTreatment() {
  return {
    ...validDraft(), id: "fictional-base", tenantId: "fictional-tenant", projectId: "fictional-project",
    title: inheritedText[0], tagline: inheritedText[1], content: inheritedText[2],
    clientName: "Saved fictional client", partnershipCredit: "Saved fictional partner", directorName: "Saved fictional director", directorRole: "Saved director role",
    slides: validDraft().slides.map((slide, index) => ({
      ...slide, heading: inheritedText[3], kicker: inheritedText[4], body: inheritedText[5],
      content: { ...slide.content, inherited: inheritedText[6] },
      backgroundImageUrl: index === 0 ? imageUrl : null,
      backgroundCropPosition: index === 0 ? "right center" : null, overlayDirection: index === 0 ? "left" : null,
    })),
    agentContext: { direction: "ORIGINAL_DIRECTION: a warm lantern demonstration for first-time campers.", sources: [], images: [imageFixture], reviewNotes: [], requestId: "00000000-0000-4000-8000-000000000020" },
  };
}
type HarnessFixture = { base?: ReturnType<typeof existingTreatment>; image?: boolean; request?: Record<string, unknown> };

function promptText(call: LanguageModelV3CallOptions) {
  return call.prompt.flatMap((message) => typeof message.content === "string" ? [message.content] : message.content.flatMap((part) => part.type === "text" ? [part.text] : [])).join("\n");
}

function harness(respond: Responder, transport: "mock" | "gateway" = "mock", fixture: HarnessFixture = {}) {
  const saves: SavedInput[] = [];
  const sdkErrors: unknown[] = [];
  const generateOptions: Array<Parameters<typeof ai.generateObject>[0]> = [];
  const wireCalls: LanguageModelV3CallOptions[] = [];
  const logs: Array<{ context: Record<string, unknown>; error: unknown; options?: { report?: boolean } }> = [];
  const imageReads: string[] = [];
  let attempts = 0;
  const reply = async (call: LanguageModelV3CallOptions): Promise<LanguageModelV3GenerateResult> => ({
    content: [{ type: "text", text: respond({ attempt: ++attempts, prompt: promptText(call), saveCount: saves.length, call }) }],
    finishReason: { unified: "stop", raw: "stop" }, warnings: [],
    usage: { inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 40, text: 40, reasoning: 0 } },
  });
  const model = new MockLanguageModelV3({ doGenerate: reply });
  const transportModel = transport === "gateway" ? createGateway({
    // This explicit placeholder prevents credential lookup. The supplied fetch
    // handles every request locally; no network request is performed.
    apiKey: "offline-synthetic-placeholder", baseURL: "https://offline.gateway.invalid",
    fetch: async (url, init) => {
      assert.equal(new URL(String(url)).origin, "https://offline.gateway.invalid");
      assert.ok(typeof init?.body === "string", "Gateway serializes its request body");
      const call = JSON.parse(init.body) as LanguageModelV3CallOptions;
      wireCalls.push(call);
      return new Response(JSON.stringify(await reply(call)), { status: 200, headers: { "content-type": "application/json" } });
    },
  })("anthropic/claude-sonnet-4.6") : model;
  const root = process.cwd();
  const file = path.join(root, "lib/treatment-agent.ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const runtimeRequire = createRequire(import.meta.url);
  const exports: Record<string, unknown> = {};
  const unexpected = () => { throw new Error("Unexpected infrastructure access in the provider acceptance gate"); };
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id === "ai") return {
      ...ai,
      generateObject: async (options: Parameters<typeof ai.generateObject>[0]) => {
        // Preserve the actual schema, validation and SDK error envelope. Only
        // replace the network model; never inject a prevalidated object.
        generateOptions.push(options);
        try { return await ai.generateObject({ ...options, model: transportModel }); }
        catch (error) { sdkErrors.push(error); throw error; }
      },
    };
    if (id === "@/lib/prisma") return { prisma: { project: { findFirst: async () => ({ id: "fictional-project", name: "Fictional lantern launch", clientName: "Fictional Lantern Company" }) }, treatment: { findFirst: async (query: { where: { id: string; projectId: string } }) => {
      if (!fixture.base) return unexpected();
      assert.deepEqual(query.where, { id: fixture.base.id, projectId: "fictional-project" });
      return fixture.base;
    } } } };
    if (id === "@/lib/tenant-context") return { requireTenant: () => ({ tenantId: "fictional-tenant", writable: true }) };
    if (id === "@/lib/ai/model-call") return { runStructuredModelCall, ModelCallError };
    if (id === "@/lib/logger") return { logError: (context: Record<string, unknown>, error: unknown, options?: { report?: boolean }) => logs.push({ context: structuredClone(context), error, options }) };
    if (id === "@/lib/ai/spend-guard") return { assertAiSpendAllowed: async () => {} };
    if (id === "@/lib/tenant-branding") return { getWorkspaceBrand: async () => ({ companyName: "Fictional Production Company" }) };
    if (id === "@/lib/intake/blob-store") return { getIntakeBlobStore: unexpected };
    if (id === "@/lib/treatment-blob-store") return { getTreatmentBlobStore: () => {
      if (!fixture.image) return unexpected();
      return { get: async (key: string) => { assert.equal(key, imageFixture.key); imageReads.push(key); return imageBytes; } };
    } };
    if (id === "@/lib/treatment-assets") return {
      isTreatmentAssetKey: (key: string, tenantId: string, projectId: string) => {
        if (!fixture.image) return unexpected();
        assert.equal(tenantId, "fictional-tenant"); assert.equal(projectId, "fictional-project");
        return key === imageFixture.key;
      },
      treatmentAssetKeyFromUrl: (url: string | null, tenantId: string, projectId: string) => {
        if (!fixture.base) return unexpected();
        assert.equal(tenantId, "fictional-tenant"); assert.equal(projectId, "fictional-project");
        assert.ok(url === imageUrl || url === null);
        return url === imageUrl ? imageFixture.key : null;
      },
      validateTreatmentImageBytes: async (bytes: Uint8Array) => {
        if (!fixture.image) return unexpected();
        assert.deepEqual(bytes, imageBytes); return { contentType: "image/png" };
      },
    };
    if (id === "@/lib/treatment-agent-contract") return contract;
    if (id === "@/lib/treatment-versions") return {
      findCompletedTreatmentRequest: async () => null,
      createTreatmentVersion: async (input: SavedInput) => { saves.push(structuredClone(input)); return { id: "saved-fictional-treatment" }; },
      serializeTreatment: unexpected, treatmentFingerprint: (base: unknown) => { assert.equal(base, fixture.base); return baseFingerprint; }, TREATMENT_INCLUDE: {},
    };
    return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
  }, exports);
  const generate = exports.generateTreatmentForProject as (input: { projectId: string; createdBy: string; request: unknown }) => Promise<{ id: string }>;
  const run = (overrides: Record<string, unknown> = {}) => generate({
    projectId: "fictional-project", createdBy: "Fictional director",
    request: { requestId: randomUUID(), direction: "Build a calm, practical thirty-second launch film for this fictional portable lantern.", images: [],
      sources: [{ id: "fictional-brief", name: "Fictional brief.txt", text: "Features: warm dimmable light, USB-C charging and a fold-flat handle. Propose a one-day studio shoot. Crew, location and dates are unconfirmed.", warnings: [] }], ...fixture.request, ...overrides },
  });
  return { run, model, saves, sdkErrors, generateOptions, wireCalls, logs, imageReads };
}

interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  required?: string[];
  additionalProperties?: boolean | SchemaNode;
  anyOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  maxLength?: number;
  maxItems?: number;
}

function resolve(node: SchemaNode, root: SchemaNode): SchemaNode {
  if (!node.$ref) return node;
  assert.ok(node.$ref.startsWith("#/"), "provider schema uses a local reference");
  let current: unknown = root;
  for (const segment of node.$ref.slice(2).split("/")) current = (current as Record<string, unknown>)[segment.replace(/~1/g, "/").replace(/~0/g, "~")];
  assert.ok(current && typeof current === "object", `resolvable schema reference ${node.$ref}`);
  return resolve(current as SchemaNode, root);
}

function alternatives(node: SchemaNode, root: SchemaNode): SchemaNode[] {
  const resolved = resolve(node, root);
  return (resolved.anyOf ?? resolved.oneOf)?.flatMap((branch) => alternatives(branch, root)) ?? [resolved];
}

type FieldSpec = number | { fields: Record<string, FieldSpec>; required?: string[] } | { maxItems: number; item: FieldSpec };
const columns: FieldSpec = { maxItems: 3, item: { fields: { title: 60, text: 320 }, required: ["title", "text"] } };
const experience: FieldSpec = { fields: { title: 60, text: 320 }, required: ["title", "text"] };
const testItems: FieldSpec = { maxItems: 3, item: { fields: { header: 60, tagline: 100, desc: 240 }, required: ["header", "desc"] } };
const row: FieldSpec = { fields: { title: 60, date: 40, desc: 150 }, required: ["title", "date", "desc"] };
const layouts: Record<typeof slots[number], FieldSpec> = {
  cover: { fields: { titleTop: 60, titleAccent: 60, titleBottom: 60, primaryTagline: 120, secondaryTagline: 160 } },
  opportunity: { fields: { stats: { maxItems: 4, item: { fields: { num: 24, label: 60 }, required: ["num", "label"] } } }, required: ["stats"] },
  vision: { fields: { items: { maxItems: 5, item: 130 }, tagline: 200 }, required: ["items"] },
  camera: { fields: { columns, experience }, required: ["columns"] },
  "tests-1": { fields: { items: testItems, safetyNote: 160 }, required: ["items"] },
  "tests-2": { fields: { items: testItems, safetyNote: 160 }, required: ["items"] },
  tone: { fields: { items: testItems, safetyNote: 160 }, required: ["items"] },
  production: { fields: { prep: { maxItems: 2, item: row }, shoot: { maxItems: 4, item: row }, safetyNote: 160 }, required: ["prep", "shoot"] },
  crew: { fields: { columns, experience }, required: ["columns"] },
  location: { fields: { columns }, required: ["columns"] },
  closing: { fields: { closingHeading: 80, closingHeadingLine2: 80 } },
};

function assertField(node: SchemaNode, expected: FieldSpec, root: SchemaNode, label: string) {
  const type = typeof expected === "number" ? "string" : "fields" in expected ? "object" : "array";
  const shape = alternatives(node, root).find((candidate) => candidate.type === type || Array.isArray(candidate.type) && candidate.type.includes(type));
  assert.ok(shape, `${label} declares ${type}`);
  if (typeof expected === "number") { assert.equal(shape.maxLength, expected, `${label} preserves the copy limit`); return; }
  if ("maxItems" in expected) {
    assert.equal(shape.maxItems, expected.maxItems, `${label} preserves the layout capacity`);
    assert.ok(shape.items, `${label} declares item fields`);
    assertField(shape.items, expected.item, root, `${label}[]`);
    return;
  }
  assert.equal(shape.additionalProperties, false, `${label} is closed`);
  assert.deepEqual(Object.keys(shape.properties ?? {}).sort(), Object.keys(expected.fields).sort(), `${label} names precisely its layout fields`);
  for (const required of expected.required ?? []) assert.ok(shape.required?.includes(required), `${label}.${required} is required`);
  for (const [key, spec] of Object.entries(expected.fields)) assertField(shape.properties![key], spec, root, `${label}.${key}`);
}

function assertClosedObjects(node: unknown, at = "schema") {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((value, index) => assertClosedObjects(value, `${at}.${index}`)); return; }
  const object = node as Record<string, unknown>;
  if (object.type === "object" || object.properties) assert.equal(object.additionalProperties, false, `${at} is a closed provider object`);
  for (const [key, value] of Object.entries(object)) assertClosedObjects(value, `${at}.${key}`);
}

function schemaComplexity(node: unknown): { optional: number; unions: number; oneOf: number } {
  const total = { optional: 0, unions: 0, oneOf: 0 };
  if (!node || typeof node !== "object") return total;
  if (!Array.isArray(node)) {
    const schema = node as SchemaNode;
    if (schema.properties) total.optional += Object.keys(schema.properties).filter((key) => !schema.required?.includes(key)).length;
    if (schema.anyOf || Array.isArray(schema.type) && schema.type.length > 1) total.unions++;
    if (schema.oneOf) total.oneOf++;
  }
  for (const value of Object.values(node)) {
    const child = schemaComplexity(value);
    total.optional += child.optional;
    total.unions += child.unions;
    total.oneOf += child.oneOf;
  }
  return total;
}

async function emittedSchema() {
  const h = harness(() => JSON.stringify(validDraft()));
  await h.run();
  const format = h.model.doGenerateCalls[0].responseFormat;
  assert.equal(format?.type, "json");
  assert.ok(format && "schema" in format && format.schema);
  return format.schema as SchemaNode;
}

test("a valid draft passes the actual SDK and reaches the treatment save boundary once", async () => {
  const draft = validDraft();
  const h = harness(() => JSON.stringify(draft));
  assert.equal((await h.run()).id, "saved-fictional-treatment");
  assert.equal(h.model.doGenerateCalls.length, 1);
  assert.equal(h.sdkErrors.length, 0);
  assert.equal(h.saves.length, 1);
  assert.deepEqual(h.saves[0].draft, contract.validateTreatmentAgentDraft(draft, references));
});

test("the agent explicitly selects Anthropic JSON-tool structured output", async () => {
  const h = harness(() => JSON.stringify(validDraft()));
  await h.run();
  assert.equal(h.generateOptions.length, 1);
  assert.equal(h.generateOptions[0].model, "anthropic/claude-sonnet-4.6", "the treatment model remains unchanged");
  assert.equal(h.generateOptions[0].providerOptions?.anthropic?.structuredOutputMode, "jsonTool", "the actual agent call must opt out of native strict grammar compilation");
  assert.equal(h.model.doGenerateCalls[0].providerOptions?.anthropic?.structuredOutputMode, "jsonTool", "the installed SDK preserves the agent's output mode");
  assert.equal(h.saves.length, 1);
});

test("the agent's JSON-tool option survives the installed SDK and Gateway wire transport", async () => {
  const h = harness(() => JSON.stringify(validDraft()), "gateway");
  assert.equal((await h.run()).id, "saved-fictional-treatment");
  assert.equal(h.generateOptions.length, 1);
  assert.equal(h.wireCalls.length, 1, "the happy path makes one offline Gateway request");
  assert.equal(h.wireCalls[0].providerOptions?.anthropic?.structuredOutputMode, "jsonTool", "Gateway must transmit the explicit Anthropic JSON-tool mode");
  assert.equal(h.wireCalls[0].responseFormat?.type, "json", "the response remains structured and schema-validated");
  assert.equal(h.sdkErrors.length, 0);
  assert.equal(h.saves.length, 1);
  assert.deepEqual(h.saves[0].draft, contract.validateTreatmentAgentDraft(validDraft(), references));
});

test("the actual SDK schema retains its documented composition and numeric complexity bounds", async (t) => {
  // https://platform.claude.com/docs/en/build-with-claude/structured-outputs#json-schema-limitations
  // These are schema regressions, not proof that Anthropic can compile its
  // grammar. Production rejected a schema within these numeric bounds.
  const complexity = schemaComplexity(await emittedSchema());
  t.diagnostic(`Actual provider schema: ${complexity.optional} optional parameters, ${complexity.unions} union parameters, ${complexity.oneOf} oneOf nodes.`);
  await t.test("supported composition", () => assert.equal(complexity.oneOf, 0, "the provider schema must not contain unsupported oneOf"));
  await t.test("optional parameter capacity", () => assert.ok(complexity.optional <= 24, `provider optional parameters ${complexity.optional} exceed 24`));
  await t.test("union parameter capacity", () => assert.ok(complexity.unions <= 16, `provider union parameters ${complexity.unions} exceed 16`));
});

test("the actual SDK shared slide schema explicitly describes every layout's closed content fields", async (t) => {
  const schema = await emittedSchema();
  assertClosedObjects(schema);
  const slideList = resolve(schema.properties!.slides, schema);
  assert.ok(slideList.items);
  const slide = resolve(slideList.items, schema);
  assert.equal(slide.type, "object", "one shared slide envelope avoids repeating common fields");
  assert.ok(slide.properties?.slotKey && slide.properties.content);
  assert.deepEqual(resolve(slide.properties.slotKey, schema).enum?.slice().sort(), [...slots].sort(), "all eleven slot keys remain explicit");
  assert.ok(slide.required?.includes("slotKey") && slide.required.includes("content"), "every slide requires its slot and content");
  const content = resolve(slide.properties.content, schema);
  assert.ok(content.anyOf, "content alternatives use the provider-supported anyOf union");
  assert.equal(content.oneOf, undefined, "content alternatives do not use unsupported oneOf");
  const branches = alternatives(content, schema);
  assert.equal(branches.length, 8, "the provider describes each unique existing content shape once");
  for (const slot of slots) await t.test(slot, () => {
    const expected = layouts[slot];
    assert.ok(typeof expected !== "number" && "fields" in expected);
    const keys = Object.keys(expected.fields).sort().join(",");
    const matched = branches.filter((branch) => Object.keys(branch.properties ?? {}).sort().join(",") === keys);
    assert.equal(matched.length, 1, `${slot} has one explicit matching content shape`);
    assertField(matched[0], expected, schema, `${slot}.content`);
  });
});

test("a valid content-union shape assigned to the wrong slot is rejected by the actual SDK and never saved", async () => {
  const invalid = validDraft();
  invalid.slides[2].content = structuredClone(invalid.slides[3].content); // Camera columns are not vision items.
  const h = harness(({ saveCount }) => { assert.equal(saveCount, 0); return JSON.stringify(invalid); });
  await assert.rejects(h.run(), (error: unknown) => {
    assert.ok(error instanceof ModelCallError);
    assert.equal(error.diagnostics.attempts, 2);
    assert.equal(error.diagnostics.ok, false);
    return true;
  });
  assert.equal(h.model.doGenerateCalls.length, 2);
  assert.equal(h.sdkErrors.length, 2);
  assert.ok(h.sdkErrors.every(ai.NoObjectGeneratedError.isInstance));
  assert.equal(h.saves.length, 0, "local slot/content validation remains mandatory despite the compact provider union");
});

test("SDK validation supplies an actionable layout path to one repair before saving a valid draft", async () => {
  const invalid = validDraft();
  invalid.slides[3].content = { columns: [{ title: "Too much copy", text: "x".repeat(321) }] };
  const pathPattern = /slides\.3\.content\.columns\.0\.text/;
  const h = harness(({ attempt, prompt, saveCount }) => {
    assert.equal(saveCount, 0, "no draft reaches persistence before the repair is validated");
    return JSON.stringify(attempt === 2 && pathPattern.test(prompt) ? validDraft() : invalid);
  });
  let result: { id: string } | undefined;
  let failure: unknown;
  try { result = await h.run(); } catch (error) { failure = error; }
  assert.equal(h.model.doGenerateCalls.length, 2, "one original response and one repair");
  assert.ok(ai.NoObjectGeneratedError.isInstance(h.sdkErrors[0]), "the first rejection is produced by the actual SDK");
  const repair = promptText(h.model.doGenerateCalls[1]).split("Your previous response was rejected:").at(-1)!;
  assert.match(repair, pathPattern, "the repair identifies the actual invalid layout field");
  assert.match(repair, /320/, "the repair explains the field's copy limit");
  assert.equal(failure, undefined);
  assert.equal(result?.id, "saved-fictional-treatment");
  assert.equal(h.saves.length, 1);
  assert.deepEqual(h.saves[0].draft, contract.validateTreatmentAgentDraft(validDraft(), references));
});

test("exhausted schema-invalid SDK output is bounded and never reaches persistence", async () => {
  const invalid = validDraft();
  invalid.sourceIds = ["source-from-another-project"];
  const h = harness(({ saveCount }) => { assert.equal(saveCount, 0); return JSON.stringify(invalid); });
  await assert.rejects(h.run(), (error: unknown) => {
    assert.ok(error instanceof ModelCallError);
    assert.equal(error.diagnostics.attempts, 2);
    assert.equal(error.diagnostics.ok, false);
    return true;
  });
  assert.equal(h.model.doGenerateCalls.length, 2);
  assert.equal(h.sdkErrors.length, 2);
  assert.ok(h.sdkErrors.every(ai.NoObjectGeneratedError.isInstance));
  assert.equal(h.saves.length, 0);
});

test("exhausted malformed JSON from the actual SDK never reaches persistence", async () => {
  const h = harness(({ saveCount }) => { assert.equal(saveCount, 0); return "{this is not JSON"; });
  await assert.rejects(h.run(), (error: unknown) => {
    assert.ok(error instanceof ModelCallError);
    assert.equal(error.diagnostics.attempts, 2);
    assert.equal(error.diagnostics.ok, false);
    return true;
  });
  assert.equal(h.model.doGenerateCalls.length, 2);
  assert.equal(h.sdkErrors.length, 2);
  assert.ok(h.sdkErrors.every(ai.NoObjectGeneratedError.isInstance));
  assert.equal(h.saves.length, 0);
});

test("a valid SDK response following malformed JSON saves exactly one validated draft", async () => {
  const h = harness(({ attempt, saveCount }) => { assert.equal(saveCount, 0); return attempt === 1 ? "{this is not JSON" : JSON.stringify(validDraft()); });
  assert.equal((await h.run()).id, "saved-fictional-treatment");
  assert.equal(h.model.doGenerateCalls.length, 2);
  assert.equal(h.sdkErrors.length, 1);
  assert.ok(ai.NoObjectGeneratedError.isInstance(h.sdkErrors[0]));
  assert.equal(h.saves.length, 1);
  assert.deepEqual(h.saves[0].draft, contract.validateTreatmentAgentDraft(validDraft(), references));
});

function messageText(message: LanguageModelV3CallOptions["prompt"][number]) {
  return typeof message.content === "string" ? message.content : message.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
}

function firstUser(call: LanguageModelV3CallOptions) {
  const message = call.prompt.find((entry) => entry.role === "user");
  assert.ok(message, "the provider receives the original user input");
  return message;
}

function promptPayload(call: LanguageModelV3CallOptions): Record<string, unknown> {
  const content = firstUser(call).content;
  const text = typeof content === "string" ? content : content.find((part) => part.type === "text")?.text;
  assert.ok(text, "the original user message starts with the structured drafting context");
  return JSON.parse(text) as Record<string, unknown>;
}

function nestedObjects(value: unknown): Record<string, unknown>[] {
  if (!value || typeof value !== "object") return [];
  return [...(Array.isArray(value) ? [] : [value as Record<string, unknown>]), ...Object.values(value).flatMap(nestedObjects)];
}

function baseInput(base: ReturnType<typeof existingTreatment>) {
  return {
    baseTreatmentId: base.id, baseFingerprint, images: [imageFixture],
    direction: "CURRENT_DIRECTION: build a clear thirty-second lantern film for first-time campers.",
    sources: [{ id: "fictional-brief", name: "Fictional brief.txt", text: "CURRENT_SOURCE: only warm dimmable light, USB-C charging and a fold-flat handle are supplied.", warnings: [] }],
  };
}

test("explicit fresh builds exclude inherited prose while retaining source, image, concurrency and credits", async (t) => {
  for (const nullCredits of [false, true]) await t.test(nullCredits ? "saved null credits remain null" : "saved credits survive null model credits", async () => {
    const base = existingTreatment();
    if (nullCredits) Object.assign(base, { clientName: null, partnershipCredit: null, directorName: null, directorRole: null });
    const before = structuredClone(base);
    const input = { ...baseInput(base), mode: "build", briefDirection: "UPDATED_BRIEF: the same three supplied features in a fresh film treatment." };
    const output = validDraft();
    Object.assign(output, nullCredits
      ? { clientName: "Invented client", partnershipCredit: "Invented partner", directorName: "Invented director", directorRole: "Invented role" }
      : { clientName: null, partnershipCredit: null, directorName: null, directorRole: null });
    const h = harness(() => JSON.stringify(output), "mock", { base, image: true, request: input });
    await h.run();
    const call = h.model.doGenerateCalls[0];
    const payload = promptPayload(call);
    assert.equal(payload.task, "Build a new treatment");
    const text = JSON.stringify(call.prompt);
    for (const poison of inheritedText) assert.equal(text.includes(poison), false, `${poison} cannot anchor a fresh build`);
    for (const source of [input.direction, input.briefDirection, base.agentContext.direction, input.sources[0].text]) assert.ok(text.includes(source), "source and current/original direction remain available");
    for (const key of ["clientName", "partnershipCredit", "directorName", "directorRole"] as const) {
      assert.ok(nestedObjects(payload).some((object) => object[key] === base[key]), `${key} remains explicit model context, including null`);
      assert.equal(h.saves[0].draft[key], base[key], `${key} is preserved deterministically before persistence`);
    }
    assert.ok(nestedObjects(payload).some((object) => object.slotKey === "cover" && object.imageId === imageFixture.id && object.backgroundCropPosition === "right center" && object.overlayDirection === "left"), "fresh context retains the exact supplied cover image and framing without its old prose");
    const content = firstUser(call).content;
    const imagePart = Array.isArray(content) ? content.find((part) => part.type === "file" && part.mediaType === "image/png") : undefined;
    assert.ok(imagePart?.type === "file", "the actual SDK carries the supplied image as a V3 file part");
    assert.deepEqual(imagePart.data, imageBytes, "the provider receives the exact supplied image bytes");
    assert.deepEqual(h.imageReads, [imageFixture.key]);
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].baseTreatmentId, base.id);
    assert.equal(h.saves[0].baseFingerprint, baseFingerprint);
    assert.deepEqual(h.saves[0].agentContext.images, input.images);
    assert.deepEqual(h.saves[0].agentContext.sources, input.sources);
    assert.equal(h.saves[0].agentContext.direction, input.briefDirection);
    assert.equal(h.saves[0].draft.title, output.title, "fresh title is saved");
    assert.equal(h.saves[0].draft.tagline, output.tagline, "fresh tagline is saved");
    assert.equal(h.saves[0].draft.slides[0].imageId, undefined, "image omission retains the existing persistence semantics");
    assert.deepEqual(base, before, "building never mutates the saved base");
  });
});

test("explicit and legacy deck/page revisions retain existing copy context", async (t) => {
  for (const mode of [undefined, "revise"] as const) for (const slotKey of [undefined, "tests-1"] as const) await t.test(`${mode ?? "legacy"} ${slotKey ?? "whole deck"}`, async () => {
    const base = existingTreatment();
    const output = validDraft();
    if (slotKey) output.slides = output.slides.filter((slide) => slide.slotKey === slotKey);
    const input = { ...baseInput(base), ...(mode ? { mode } : {}), ...(slotKey ? { slotKey } : {}) };
    const h = harness(() => JSON.stringify(output), "mock", { base, image: true, request: input });
    await h.run();
    const payload = promptPayload(h.model.doGenerateCalls[0]);
    assert.equal(payload.task, slotKey ? `Revise only ${slotKey}` : "Revise the whole deck");
    const text = JSON.stringify(payload);
    for (const poison of inheritedText) assert.ok(text.includes(poison), "revision retains the copy being revised");
    assert.ok(text.includes(base.agentContext.direction));
    assert.ok(text.includes(input.sources[0].text));
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].slotKey, slotKey);
    assert.equal(h.saves[0].baseTreatmentId, base.id);
    assert.equal(h.saves[0].baseFingerprint, baseFingerprint);
  });
});

test("explicit builds still reject stale base fingerprints before provider work", async () => {
  const base = existingTreatment();
  const h = harness(() => JSON.stringify(validDraft()), "mock", { base, image: true, request: { ...baseInput(base), mode: "build", baseFingerprint: "stale" } });
  await assert.rejects(h.run(), (error: unknown) => error instanceof contract.TreatmentAgentError && error.status === 409);
  assert.equal(h.model.doGenerateCalls.length, 0);
  assert.equal(h.saves.length, 0);
});

test("the actual SDK/Gateway repair includes the rejected assistant candidate before the exact repair note", async (t) => {
  const invalid = validDraft();
  invalid.slides[3].content = { columns: [{ title: "Candidate with excess copy", text: "x".repeat(321) }] };
  const checked = contract.treatmentAgentDraftSchemaFor(references).safeParse(invalid);
  assert.equal(checked.success, false);
  if (checked.success) throw new Error("The test candidate must violate the frozen contract");
  const issueText = checked.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  for (const [name, candidate] of [["schema-invalid JSON", JSON.stringify(invalid)], ["malformed JSON at the 80000-character boundary", "{" + "MALFORMED_CANDIDATE_".repeat(5000).slice(0, 79_999)]] as const) await t.test(name, async () => {
    const h = harness(({ attempt, call, saveCount }) => {
      assert.equal(saveCount, 0, "no draft is saved during repair");
      const assistant = call.prompt.find((message) => message.role === "assistant");
      return attempt === 2 && assistant && messageText(assistant) === candidate ? JSON.stringify(validDraft()) : candidate;
    }, "gateway", { image: true, request: { images: [imageFixture] } });
    let result: { id: string } | undefined;
    let failure: unknown;
    try { result = await h.run(); } catch (error) { failure = error; }
    assert.equal(h.wireCalls.length, 2, "only the initial response and one repair reach Gateway");
    assert.ok(ai.NoObjectGeneratedError.isInstance(h.sdkErrors[0]), "the rejection comes from installed SDK validation");
    const original = h.wireCalls[0];
    const retry = h.wireCalls[1];
    const messages = retry.prompt.filter((message) => message.role !== "system");
    assert.deepEqual(messages.map((message) => message.role), ["user", "assistant", "user"], "the original input, rejected candidate and repair note retain their distinct roles");
    assert.deepEqual(messages[0], firstUser(original), "source and image parts survive the real Gateway serialization unchanged");
    assert.ok(messageText(messages[1]) === candidate, "the entire rejected candidate is supplied verbatim, without truncation");
    const errorText = name === "schema-invalid JSON" ? issueText : (h.sdkErrors[0] as Error).message;
    assert.equal(messageText(messages[2]), `Your previous response was rejected: ${errorText}. Return ONLY a value that exactly matches the required schema.`);
    assert.equal(retry.providerOptions?.anthropic?.structuredOutputMode, "jsonTool");
    assert.equal(failure, undefined);
    assert.equal(result?.id, "saved-fictional-treatment");
    assert.equal(h.saves.length, 1);
    assert.deepEqual(h.saves[0].draft, contract.validateTreatmentAgentDraft(validDraft(), references));
  });
});

test("a rejected candidate larger than 80000 characters stops before another provider call or save", async () => {
  const candidate = "{" + "OVERSIZED_PRIVATE_CANDIDATE_".repeat(4000).slice(0, 80_000);
  assert.equal(candidate.length, 80_001);
  const h = harness(({ attempt }) => attempt === 1 ? candidate : JSON.stringify(validDraft()), "gateway");
  let failure: unknown;
  try { await h.run(); } catch (error) { failure = error; }
  assert.equal(h.wireCalls.length, 1, "oversized output is never truncated into another provider request");
  assert.ok(failure, "oversized output fails honestly");
  assert.equal(h.saves.length, 0);
  assert.ok(h.logs.every((entry) => !JSON.stringify(entry.context).includes("OVERSIZED_PRIVATE_CANDIDATE_")));
});

test("oversized parseable schema-invalid JSON cannot clear its cap by compacting trailing whitespace", async () => {
  const invalid = validDraft();
  invalid.slides[3].content = { columns: [{ title: "OVERSIZED_PARSEABLE_PRIVATE_CANDIDATE", text: "x".repeat(321) }] };
  const compact = JSON.stringify(invalid);
  assert.ok(compact.length < 80_000);
  const candidate = compact + " ".repeat(80_001 - compact.length);
  assert.equal(candidate.length, 80_001);
  assert.deepEqual(JSON.parse(candidate), invalid, "the oversized raw response is parseable JSON");
  assert.equal(contract.treatmentAgentDraftSchemaFor(references).safeParse(invalid).success, false, "the parsed candidate still needs a schema repair");
  const h = harness(({ attempt }) => attempt === 1 ? candidate : JSON.stringify(validDraft()), "gateway");
  let failure: unknown;
  try { await h.run(); } catch (error) { failure = error; }
  assert.ok(ai.NoObjectGeneratedError.isInstance(h.sdkErrors[0]), "the actual SDK rejects the schema-invalid response");
  assert.equal(h.sdkErrors[0].text, candidate, "the SDK preserves the full oversized raw candidate");
  assert.equal(h.wireCalls.length, 1, "compacting rejected JSON must not authorize another provider call");
  assert.ok(failure instanceof ModelCallError, "oversized rejected output fails honestly");
  assert.equal(h.saves.length, 0);
  assert.equal(h.logs.length, 1);
  assert.equal(h.logs[0].context.attempts, 1);
  assert.ok(!JSON.stringify(h.logs[0].context).includes("OVERSIZED_PARSEABLE_PRIVATE_CANDIDATE"));
});

test("exhausted validation logs only fixed issue codes, whitelisted paths and attempt/duration counts", async () => {
  const codes = new Set(["invalid_type", "too_big", "too_small", "invalid_value", "invalid_format", "not_multiple_of", "unrecognized_keys", "invalid_union", "invalid_key", "invalid_element", "custom"]);
  const fields = new Set(["title", "clientName", "partnershipCredit", "directorName", "directorRole", "tagline", "reviewNotes", "sourceIds", "slides", "slotKey", "enabled", "kicker", "heading", "body", "content", "imageId", "backgroundCropPosition", "overlayDirection", "titleTop", "titleAccent", "titleBottom", "primaryTagline", "secondaryTagline", "stats", "items", "columns", "experience", "safetyNote", "prep", "shoot", "closingHeading", "closingHeadingLine2", "num", "label", "text", "header", "desc", "date"]);
  const errorMessages: string[] = [];
  for (const suffix of ["ALPHA", "BETA"]) {
    const sentinels = [`PRIVATE_SOURCE_${suffix}`, `PRIVATE_CANDIDATE_${suffix}`, `PRIVATE_KEY_${suffix}`, `PRIVATE_FILENAME_${suffix}`];
    const invalid = validDraft();
    invalid.slides[3].content = { columns: [{ title: "Invalid private example", text: (sentinels[1] + "x").repeat(30), [sentinels[2]]: sentinels[1] }] };
    const h = harness(({ saveCount }) => { assert.equal(saveCount, 0); return JSON.stringify(invalid); }, "gateway", {
      request: { sources: [{ id: "fictional-brief", name: sentinels[3], text: sentinels[0], warnings: [] }] },
    });
    await assert.rejects(h.run(), ModelCallError);
    assert.equal(h.wireCalls.length, 2);
    assert.equal(h.saves.length, 0);
    assert.equal(h.logs.length, 1, "one sanitized receipt describes the exhausted call");
    const { context, error, options } = h.logs[0];
    assert.equal(options?.report, false, "the diagnostic receipt does not duplicate the route's generic monitoring event");
    assert.deepEqual(Object.keys(context).sort(), ["route", "attempts", "durationMs", "issues"].sort(), "diagnostics contain only the frozen metadata fields");
    assert.equal(context.attempts, 2);
    assert.equal(typeof context.durationMs, "number");
    assert.ok(Number.isFinite(context.durationMs) && Number(context.durationMs) >= 0);
    assert.ok(Array.isArray(context.issues) && context.issues.length > 0);
    for (const issue of context.issues as Array<Record<string, unknown>>) {
      assert.deepEqual(Object.keys(issue).sort(), ["code", "path"]);
      assert.ok(typeof issue.code === "string" && codes.has(issue.code), "the code belongs to the fixed validation vocabulary");
      assert.equal(typeof issue.path, "string");
      assert.ok(String(issue.path).split(".").every((part) => fields.has(part) || /^(?:[0-9]|1[01])$/.test(part)), "only schema field names and bounded array indices enter diagnostic paths");
    }
    assert.ok((context.issues as Array<{ path: string }>).some((issue) => issue.path === "slides.3.content.columns.0.text"), "the receipt identifies the actionable nested field");
    assert.ok(error instanceof Error && error.name === "Error" && !("cause" in error), "logging receives a new fixed Error without the provider cause chain");
    errorMessages.push(error.message);
    const logged = JSON.stringify(context) + error.message + error.stack;
    for (const sentinel of sentinels) assert.equal(logged.includes(sentinel), false, "private source, output, keys and filenames never enter logs");
    assert.equal(logged.includes((h.sdkErrors[0] as Error).message), false, "raw SDK errors are not logged");
    assert.equal(logged.includes("Too big"), false, "raw validation messages are not logged");
  }
  assert.equal(errorMessages[0], errorMessages[1], "the error text is fixed across distinct rejected drafts");
});
