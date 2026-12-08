/** Frozen T14 gate: execute the storage adapter with isolated environment and SDK seams. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import * as intake from "../../lib/intake/blob-store";
import type { IntakeBlobStore } from "../../lib/intake/blob-store";

interface Runtime {
  nodeEnv: string | undefined;
  storeId: string | undefined;
  nodeTestContext: string | undefined;
}
interface BlobApi {
  put(key: string, bytes: Uint8Array, options: Record<string, unknown>): Promise<{ url: string }>;
  get(key: string, options: Record<string, unknown>): Promise<{ statusCode: number; stream: ReadableStream<Uint8Array> | null } | null>;
  del(key: string, options: Record<string, unknown>): Promise<void>;
}
interface Subject {
  createTreatmentBlobStore(runtime: Runtime, api?: BlobApi): IntakeBlobStore;
  getTreatmentBlobStore(): IntakeBlobStore;
}
type Call = { operation: string; key: string; options: Record<string, unknown> };
const subjectPath = path.join(process.cwd(), "lib/treatment-blob-store.ts");
const key = "tenants/fictional_tenant/treatment/fictional_project/11111111-1111-4111-8111-111111111111.png";
const bytes = new Uint8Array([1, 2, 3, 4]);
const configured: Runtime = { nodeEnv: "production", storeId: "store_fictional_treatment_a", nodeTestContext: undefined };

function harness(values: Record<string, string | undefined> = {}) {
  const calls: Call[] = [];
  const oidc: { calls: number; result?: string | Error } = { calls: 0 };
  const objects = new Map<string, Uint8Array>();
  const address = (pathname: string, options: Record<string, unknown>) => `${String(options.storeId)}:${pathname}`;
  const api: BlobApi = {
    async put(pathname, payload, options) {
      calls.push({ operation: "put", key: pathname, options });
      objects.set(address(pathname, options), new Uint8Array(payload));
      return { url: `https://fictional.private.blob.invalid/${pathname}` };
    },
    async get(pathname, options) {
      calls.push({ operation: "get", key: pathname, options });
      const found = objects.get(address(pathname, options));
      if (!found) return null;
      return { statusCode: 200, stream: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(found.slice()); controller.close(); } }) };
    },
    async del(pathname, options) {
      calls.push({ operation: "del", key: pathname, options });
      objects.delete(address(pathname, options));
    },
  };
  const allowed = new Set(["NODE_ENV", "NODE_TEST_CONTEXT", "TREATMENT_BLOB_STORE_ID"]);
  const env = { ...values };
  const isolatedProcess = { env: new Proxy(env, { get(target, property) {
    if (typeof property === "string") assert.ok(allowed.has(property), `treatment storage must not read unrelated environment variable ${property}`);
    return Reflect.get(target, property);
  } }) };
  const isolatedGlobal: Record<string, unknown> = {};
  const { outputText } = ts.transpileModule(readFileSync(subjectPath, "utf8"), {
    fileName: subjectPath, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", "process", "globalThis", outputText)((id: string) => {
    if (id === "@vercel/blob") return api;
    if (id === "@vercel/oidc") return { getVercelOidcToken: async () => {
      oidc.calls++;
      if (oidc.result instanceof Error) throw oidc.result;
      return oidc.result ?? `fictional-managed-oidc-${oidc.calls}`;
    } };
    if (id === "@/lib/intake/blob-store" || id === "./intake/blob-store") return {
      ...intake,
      getIntakeBlobStore: () => { throw new Error("Treatment storage must not fall back to the generic intake store"); },
    };
    if (id === "node:process" || id === "process") return isolatedProcess;
    throw new Error(`Unexpected infrastructure dependency in treatment storage gate: ${id}`);
  }, exports, isolatedProcess, isolatedGlobal);
  return { subject: exports as unknown as Subject, api, calls, oidc, env, isolatedGlobal };
}

async function privateRoundTrip(store: IntakeBlobStore, calls: Call[], managedOidc = false) {
  assert.notEqual(store.kind, "in-memory");
  assert.deepEqual(await store.put(key, bytes, { contentType: "image/png" }), { key }, "persist only the existing tenant/project key");
  assert.deepEqual(await store.get(key), bytes);
  await store.del(key);
  assert.equal(await store.get(key), null);
  assert.deepEqual(calls.map((call) => [call.operation, call.key, call.options.storeId, call.options.access]), [
    ["put", key, configured.storeId, "private"],
    ["get", key, configured.storeId, "private"],
    ["del", key, configured.storeId, undefined],
    ["get", key, configured.storeId, "private"],
  ]);
  assert.equal(calls[0].options.addRandomSuffix, false, "the storage adapter preserves the existing image key");
  assert.equal(calls[0].options.contentType, "image/png");
  for (const [index, call] of calls.entries()) {
    assert.equal("token" in call.options, false, "no static credential is passed to the SDK");
    if (managedOidc) assert.equal(call.options.oidcToken, `fictional-managed-oidc-${index + 1}`, "each SDK operation receives its own freshly managed OIDC value");
    else assert.equal("oidcToken" in call.options, false, "the injected API seam contains only store configuration");
  }
}

test("the default treatment adapter explicitly binds private SDK put/get/delete to the dedicated store", async () => {
  const h = harness();
  await privateRoundTrip(h.subject.createTreatmentBlobStore(configured), h.calls, true);
  assert.equal(h.oidc.calls, 4, "managed OIDC is obtained per operation, including repeated reads");
  assert.ok(!JSON.stringify(h.isolatedGlobal).includes("fictional-managed-oidc"));
});

test("the injected SDK-compatible API has the same private store-binding contract", async () => {
  const h = harness();
  await privateRoundTrip(h.subject.createTreatmentBlobStore(configured, h.api), h.calls);
  assert.equal(h.oidc.calls, 0, "the injected API owns its own infrastructure dependencies");
});

for (const operation of ["put", "get", "del"] as const) {
  for (const [label, result] of [
    ["missing request credential", new Error("Fictional missing managed OIDC request credential")],
    ["malformed token rejection", new Error("Fictional invalid managed OIDC token")],
    ["expired token refresh rejection", new Error("Fictional expired OIDC refresh failure")],
    ["empty managed token", ""],
    ["whitespace managed token", " \t "],
  ] as const) test(`${operation} fails closed before the Blob SDK on ${label}, even with generic credentials`, async () => {
    const h = harness({ NODE_ENV: "production", TREATMENT_BLOB_STORE_ID: configured.storeId,
      BLOB_STORE_ID: "store_fictionalgeneric",
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_fictionalgeneric_secret" });
    h.oidc.result = result;
    const before = { ...h.env };
    const store = h.subject.getTreatmentBlobStore();
    await assert.rejects(() => operation === "put" ? store.put(key, bytes) : store[operation](key), intake.IntakeBlobStoreUnavailableError);
    assert.equal(h.oidc.calls, 1);
    assert.equal(h.calls.length, 0, "failed OIDC must never enter the SDK's generic credential fallback");
    assert.deepEqual(h.env, before, "the application must not mutate credentials or store selection");
    assert.ok(!JSON.stringify(h.isolatedGlobal).includes("fictional-ambient-oidc"));
  });
}

test("header-only production executes the actual OIDC getter and Blob resolver without an environment token", () => {
  // Execute the real storage helper and installed OIDC/resolver code, replacing
  // only Blob HTTP operations; fictional future-expiry request tokens need no refresh.
  const probe = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { readdirSync, readFileSync } from "node:fs";
    import { createRequire } from "node:module";
    import path from "node:path";
    import { pathToFileURL } from "node:url";
    import ts from "typescript";
    const require = createRequire(path.join(process.cwd(), "package.json"));
    const directory = path.dirname(require.resolve("@vercel/blob"));
    const chunk = readdirSync(directory).find(file => /^chunk-.*\\.js$/.test(file) && readFileSync(path.join(directory, file), "utf8").includes("async function resolveBlobAuth("));
    assert.ok(chunk, "the installed SDK exposes its actual auth resolver for this gate");
    globalThis.fetch = async () => { throw new Error("Offline storage gate forbids HTTP"); };
    const { resolveBlobAuth } = await import(pathToFileURL(path.join(directory, chunk)).href);
    const oidc = require("@vercel/oidc");
    const tokenFor = id => Buffer.from('{"alg":"none"}').toString("base64url") + "." +
      Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600, fictionalId: id })).toString("base64url") + ".fictional-signature";
    let requestToken = tokenFor("put");
    globalThis[Symbol.for("@vercel/request-context")] = { get: () => ({ headers: { "x-vercel-oidc-token": requestToken } }) };
    assert.equal(process.env.VERCEL_OIDC_TOKEN, undefined, "production may provide OIDC only in request context");
    const load = (relativePath, localRequire) => {
      const fileName = path.join(process.cwd(), relativePath);
      const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
        fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      });
      const exports = {};
      new Function("require", "exports", outputText)(localRequire, exports);
      return exports;
    };
    const intake = load("lib/intake/blob-store.ts", require);
    const operations = [];
    const receivedTokens = [];
    const key = "tenants/fictional_tenant/treatment/fictional_project/11111111-1111-4111-8111-111111111111.png";
    const payload = new Uint8Array([1, 2, 3, 4]);
    const check = async (operation, pathname, options) => {
      const auth = await resolveBlobAuth(options);
      assert.equal(auth.kind, "oidc");
      assert.equal(auth.storeId, "fictionaltreatment");
      assert.equal(auth.token, requestToken, "each operation uses its current request credential");
      assert.equal(pathname, key);
      assert.equal("token" in options, false);
      if (operation !== "del") assert.equal(options.access, "private");
      operations.push(operation);
      receivedTokens.push(auth.token);
    };
    const api = {
      async put(pathname, bytes, options) {
        await check("put", pathname, options);
        assert.equal(options.addRandomSuffix, false);
        assert.equal(options.contentType, "image/png");
        assert.deepEqual(new Uint8Array(bytes), payload);
        return { url: "https://fictional.private.blob.invalid/image.png" };
      },
      async get(pathname, options) {
        await check("get", pathname, options);
        return { statusCode: 200, stream: new ReadableStream({ start(controller) { controller.enqueue(payload); controller.close(); } }) };
      },
      async del(pathname, options) { await check("del", pathname, options); },
    };
    const subject = load("lib/treatment-blob-store.ts", id => {
      if (id === "@vercel/blob") return api;
      if (id === "@vercel/oidc") return oidc;
      if (id === "@/lib/intake/blob-store") return intake;
      throw new Error("Unexpected storage dependency: " + id);
    });
    const store = subject.getTreatmentBlobStore();
    assert.deepEqual(await store.put(key, payload, { contentType: "image/png" }), { key });
    requestToken = tokenFor("get");
    assert.equal(subject.getTreatmentBlobStore(), store, "request rotation must not replace the store");
    assert.deepEqual(await store.get(key), payload);
    requestToken = tokenFor("del");
    await store.del(key);
    assert.deepEqual(operations, ["put", "get", "del"]);
    assert.equal(new Set(receivedTokens).size, 3);
    assert.ok(!JSON.stringify(globalThis.__peTreatmentBlobStore).includes("fictional-signature"), "request credentials must not enter the store cache");
    assert.equal(process.env.VERCEL_OIDC_TOKEN, undefined, "the helper must not copy request credentials to environment");
    console.log("header-only dedicated OIDC store binding verified");
  `], { cwd: process.cwd(), encoding: "utf8", timeout: 10_000, env: {
    NODE_ENV: "production", TREATMENT_BLOB_STORE_ID: "store_fictionaltreatment",
    BLOB_STORE_ID: "store_fictionalgeneric", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_fictionalgeneric_secret",
  } });
  assert.equal(probe.status, 0, probe.stderr || probe.error?.message);
  assert.equal(probe.stdout.trim(), "header-only dedicated OIDC store binding verified");
});

test("production fails closed when the dedicated store ID is missing", () => {
  const h = harness();
  for (const runtime of [
    { ...configured, storeId: undefined },
    { ...configured, storeId: "" },
    { ...configured, storeId: "   " },
    { ...configured, storeId: undefined, nodeTestContext: "child-v8" },
  ]) assert.throws(() => h.subject.createTreatmentBlobStore(runtime, h.api), intake.IntakeBlobStoreUnavailableError);
  assert.equal(h.calls.length, 0);
});

for (const [label, runtime] of [
  ["development", { ...configured, nodeEnv: "development" }],
  ["test", { ...configured, nodeEnv: "test" }],
  ["an explicit Node test context", { ...configured, nodeEnv: undefined, nodeTestContext: "child-v8" }],
] as const) test(`${label} uses dedicated memory even when remote configuration is present`, async () => {
  const h = harness();
  const store = h.subject.createTreatmentBlobStore(runtime, h.api);
  const other = h.subject.createTreatmentBlobStore(runtime, h.api);
  assert.equal(store.kind, "in-memory");
  const payload = bytes.slice();
  assert.deepEqual(await store.put(key, payload), { key });
  payload[0] = 99;
  assert.deepEqual(await store.get(key), bytes);
  assert.equal(await other.get(key), null, "a newly created memory store is independent");
  await store.del(key);
  assert.equal(await store.get(key), null);
  assert.equal(h.calls.length, 0, "development/test must never call the remote SDK adapter");
});

test("an unspecified runtime cannot accidentally activate remote storage", () => {
  const h = harness();
  assert.throws(() => h.subject.createTreatmentBlobStore({ ...configured, nodeEnv: undefined }, h.api), intake.IntakeBlobStoreUnavailableError);
  assert.equal(h.calls.length, 0);
});

test("the environment getter never falls back to generic or intake credentials", async () => {
  for (const dedicated of [{}, { TREATMENT_BLOB_STORE_ID: configured.storeId }]) {
    const h = harness({ NODE_ENV: "production", BLOB_STORE_ID: "store_generic", BLOB_READ_WRITE_TOKEN: "fictional-generic-secret", INTAKE_BLOB_READ_WRITE_TOKEN: "fictional-intake-secret", ...dedicated,
      ...(dedicated.TREATMENT_BLOB_STORE_ID ? {} : { VERCEL_OIDC_TOKEN: "fictional-oidc-secret" }) });
    if (!dedicated.TREATMENT_BLOB_STORE_ID) assert.throws(() => h.subject.getTreatmentBlobStore(), intake.IntakeBlobStoreUnavailableError);
    else {
      h.oidc.result = new Error("Fictional missing managed OIDC request credential");
      await assert.rejects(() => h.subject.getTreatmentBlobStore().get(key), intake.IntakeBlobStoreUnavailableError);
      assert.equal(h.oidc.calls, 1, "credential availability must be resolved by the official getter at operation time");
    }
    assert.equal(h.calls.length, 0);
  }
});

test("environment-selected storage survives OIDC rotation, switches store IDs and fails closed after configuration loss", async () => {
  const h = harness({ NODE_ENV: "production", TREATMENT_BLOB_STORE_ID: configured.storeId, VERCEL_OIDC_TOKEN: "fictional-oidc-secret-a" });
  const first = h.subject.getTreatmentBlobStore();
  assert.equal(h.subject.getTreatmentBlobStore(), first);
  await first.put(key, bytes);
  h.env.VERCEL_OIDC_TOKEN = "fictional-oidc-secret-b";
  assert.equal(h.subject.getTreatmentBlobStore(), first, "raw OIDC values must not form the cache key");
  h.env.TREATMENT_BLOB_STORE_ID = "store_fictional_treatment_b";
  const second = h.subject.getTreatmentBlobStore();
  assert.notEqual(second, first);
  assert.equal(await second.get(key), null, "a new store selection must not read from the old store");
  assert.equal(h.calls.at(-1)?.options.storeId, "store_fictional_treatment_b");
  h.env.VERCEL_OIDC_TOKEN = undefined;
  assert.equal(h.subject.getTreatmentBlobStore(), second, "removing a build/local environment token must not disable request-authenticated storage");
  const beforeFailure = h.calls.length;
  h.oidc.result = new Error("Fictional missing managed request credential");
  await assert.rejects(() => second.get(key), intake.IntakeBlobStoreUnavailableError);
  assert.equal(h.calls.length, beforeFailure, "a cached store must still fail closed when the next request lacks OIDC");
  h.env.VERCEL_OIDC_TOKEN = "fictional-oidc-secret-c";
  h.env.TREATMENT_BLOB_STORE_ID = undefined;
  assert.throws(() => h.subject.getTreatmentBlobStore(), intake.IntakeBlobStoreUnavailableError);
  const captured = JSON.stringify({ calls: h.calls, cache: h.isolatedGlobal });
  assert.ok(!captured.includes("fictional-oidc-secret"), "no credential value is retained in SDK arguments or global cache state");
  assert.ok(!JSON.stringify(h.isolatedGlobal).includes("fictional-managed-oidc"), "managed credentials are never cached");
});

test("the cached environment getter switches from production to isolated development memory", async () => {
  const h = harness({ NODE_ENV: "production", TREATMENT_BLOB_STORE_ID: configured.storeId, VERCEL_OIDC_TOKEN: "fictional-oidc-secret" });
  const remote = h.subject.getTreatmentBlobStore();
  await remote.put(key, bytes);
  const previousCalls = h.calls.length;
  h.env.NODE_ENV = "development";
  const local = h.subject.getTreatmentBlobStore();
  assert.equal(local.kind, "in-memory");
  assert.equal(h.subject.getTreatmentBlobStore(), local);
  assert.equal(await local.get(key), null, "development must not read production objects");
  await local.put(key, bytes);
  assert.equal(h.calls.length, previousCalls);
});

const consumers = [
  "lib/treatment-assets.ts",
  "lib/treatment-agent.ts",
  "app/api/production/projects/[id]/treatment/assets/route.ts",
  "app/api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey]/route.ts",
  "app/api/treatment/[token]/assets/route.ts",
];

for (const file of consumers) test(`${file} uses the dedicated treatment store for its upload/read path`, () => {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
  let getter: string | undefined;
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      const imported = binding.propertyName?.text ?? binding.name.text;
      assert.notEqual(imported, "getIntakeBlobStore", `${file} must not retain the generic storage fallback`);
      if (statement.moduleSpecifier.text.endsWith("/treatment-blob-store") && imported === "getTreatmentBlobStore") getter = binding.name.text;
    }
  }
  assert.ok(getter, `${file} imports the dedicated treatment storage getter`);
  let calls = 0;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === getter) calls++;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(calls > 0, `${file} must execute the dedicated getter, not only import it`);
});
