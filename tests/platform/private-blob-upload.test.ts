// lib/private-blob-upload.ts replaces handleUpload, which needs a
// BLOB_READ_WRITE_TOKEN production does not have. These pin what the glue
// promises: the route's own check runs before anything is signed, the signed
// delegation names the private store and is scoped to one pathname and `put`,
// and a missing store refuses instead of falling back to SDK defaults. The
// storage cap's database half is stubbed: these pin only that its answer is
// what gets signed, and that a workspace-less call never consults it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const STUBS: Record<string, string> = {
  "@vercel/blob": `
    export async function issueSignedToken(options) {
      (globalThis.__issued ??= []).push(options);
      return { delegationToken: "d", clientSigningToken: "c", validUntil: options.validUntil };
    }`,
  "@vercel/oidc": `export async function getVercelOidcToken() { return globalThis.__oidc ?? ""; }`,
  // The SDK half is its own concern; this stand-in drives getSignedToken the
  // way handleUploadPresigned does and hands back what it produced.
  "@vercel/blob/client": `
    export async function handleUploadPresigned({ body, webhookPublicKey, getSignedToken }) {
      if (!webhookPublicKey) throw new Error("Missing webhook public key");
      const { pathname, clientPayload, multipart } = body.payload;
      const signed = await getSignedToken(pathname, clientPayload, multipart);
      return { type: body.type, signed };
    }`,
  "@/lib/tenant-context": `export function getTenant() { return globalThis.__tenant; }`,
  // The ownership check's store and ledger lookups are their own concern;
  // these pin only that it runs, and that its refusal stops the handshake.
  "@/lib/private-blob-ownership": `
    export async function assertPathnameFree(tenantId, pathname) {
      (globalThis.__pathChecks ??= []).push({ tenantId, pathname });
      if (globalThis.__pathTaken) {
        throw Object.assign(new Error("That upload could not start. Please try the upload again."), { name: "UploadPathTakenError", httpStatus: 409 });
      }
    }`,
  "@/lib/billing/usage-caps": `
    export function declaredUploadBytes(clientPayload) {
      return clientPayload ? JSON.parse(clientPayload).__uploadBytes ?? null : null;
    }
    export async function reserveUploadBytes(args) {
      (globalThis.__reserved ??= []).push(args);
      if (globalThis.__reserveRefuses) {
        throw Object.assign(new Error("Storage is full"), { name: "UsageCapError" });
      }
      return globalThis.__reserveAnswer ?? args.routeGrantBytes;
    }`,
};

async function load() {
  const directory = await mkdtemp(join(tmpdir(), "private-blob-upload-"));
  const compiled = await build({
    entryPoints: [resolve("lib/private-blob-upload.ts")],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "stubs", setup(builder) {
      builder.onResolve({ filter: /^@vercel\/(blob|oidc)(\/client)?$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      builder.onResolve({ filter: /^@\/lib\/(tenant-context|billing\/usage-caps|private-blob-ownership)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path] }));
      builder.onResolve({ filter: /^@\/lib\// }, (args) => ({ path: resolve(`${args.path.slice(2)}.ts`) }));
    } }],
  });
  const modulePath = join(directory, "subject.mjs");
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return { module: await import(pathToFileURL(modulePath).href), cleanup: () => rm(directory, { recursive: true, force: true }) };
}

const CUT = "uploads/00000000-0000-4000-8000-000000000000/cut.mp4";

const body = (pathname: string) => ({
  type: "blob.generate-presigned-url" as const,
  payload: { pathname, clientPayload: JSON.stringify({ fileName: "cut.mp4" }), multipart: false },
});

function withEnv(values: Record<string, string | undefined>, oidc: string) {
  delete (globalThis as { __issued?: unknown }).__issued;
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  (globalThis as { __oidc?: string }).__oidc = oidc;
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    delete (globalThis as { __oidc?: string }).__oidc;
  };
}

test("a presigned upload is signed for the private store, one pathname, write only", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  const restore = withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1");
  t.after(restore);

  const seen: Array<[string, string | null]> = [];
  const result = await module.handlePrivateUpload({
    body: body(CUT),
    request: new Request("https://example.test/upload", { method: "POST" }),
    onBeforeGenerateToken: async (pathname: string, clientPayload: string | null) => {
      seen.push([pathname, clientPayload]);
      return { maximumSizeInBytes: 1024, allowedContentTypes: ["video/mp4"], tokenPayload: "{\"tenantId\":\"t1\"}" };
    },
  });

  assert.deepEqual(seen, [[CUT, JSON.stringify({ fileName: "cut.mp4" })]]);
  const issued = (globalThis as { __issued?: Array<Record<string, unknown>> }).__issued ?? [];
  assert.equal(issued.length, 1);
  const { validUntil, ...scope } = issued[0];
  assert.deepEqual(scope, {
    storeId: "store_abc", oidcToken: "oidc-1",
    pathname: CUT, operations: ["put"],
    maximumSizeInBytes: 1024, allowedContentTypes: ["video/mp4"],
  });
  assert.ok(Number(validUntil) > Date.now(), "the signed window is in the future");
  assert.equal((globalThis as { __reserved?: unknown }).__reserved, undefined, "no workspace, no cap lookup");
  assert.equal(result.signed.token.delegationToken, "d");
  assert.deepEqual(result.signed.urlOptions, {
    maximumSizeInBytes: 1024,
    allowedContentTypes: ["video/mp4"],
    tokenPayload: "{\"tenantId\":\"t1\"}",
  });
});

test("the route's refusal stops the handshake before anything is signed", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  t.after(withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1"));

  await assert.rejects(
    module.handlePrivateUpload({
      body: body(CUT),
      request: new Request("https://example.test/upload", { method: "POST" }),
      onBeforeGenerateToken: async () => { throw new Error("Project closed"); },
    }),
    /Project closed/,
  );
});

test("no store, no OIDC or no webhook key refuses rather than falling back", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  const grant = async () => ({ maximumSizeInBytes: 1 });
  const attempt = () => module.handlePrivateUpload({
    body: body("uploads/00000000-0000-4000-8000-000000000001/a.pdf"),
    request: new Request("https://example.test/upload", { method: "POST" }),
    onBeforeGenerateToken: grant,
  });

  let restore = withEnv({ TREATMENT_BLOB_STORE_ID: undefined, TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1");
  await assert.rejects(attempt(), { name: "PrivateBlobUnavailableError", message: /TREATMENT_BLOB_STORE_ID/ });
  restore();

  restore = withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "");
  await assert.rejects(attempt(), { name: "PrivateBlobUnavailableError", message: /OIDC/ });
  restore();

  restore = withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: undefined }, "oidc-1");
  await assert.rejects(attempt(), { name: "PrivateBlobUnavailableError", message: /WEBHOOK_PUBLIC_KEY/ });
  restore();
});

test("a pathname outside the route's kind is refused before anything is signed", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  t.after(withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1"));
  const attempt = (pathname: string, kind?: "proxied" | "linked") => module.handlePrivateUpload({
    body: body(pathname),
    request: new Request("https://example.test/upload", { method: "POST" }),
    kind,
    onBeforeGenerateToken: async () => ({ maximumSizeInBytes: 1 }),
  });
  const linked = "links/00000000-0000-4000-8000-000000000000/logo.png";

  await assert.rejects(attempt(linked), { name: "PrivateUploadPathError" }, "a proxied route refuses a linked path");
  await assert.rejects(attempt(CUT, "linked"), { name: "PrivateUploadPathError" }, "a linked route refuses a proxied path");
  await assert.rejects(attempt("cut.mp4"), { name: "PrivateUploadPathError" }, "a bare name is refused");
  await assert.rejects(attempt("uploads/00000000-0000-4000-8000-000000000000/../w9/x.pdf"), { name: "PrivateUploadPathError" });
  assert.equal((globalThis as { __issued?: unknown[] }).__issued, undefined, "nothing was signed");
  const ok = await attempt(linked, "linked");
  assert.equal(ok.signed.token.delegationToken, "d");
});

test("a capped workspace is signed for what the cap reserved, never the route's grant", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  t.after(withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1"));
  const globals = globalThis as { __tenant?: unknown; __reserved?: unknown[]; __reserveAnswer?: number };
  globals.__tenant = { tenantId: "t_free" };
  globals.__reserveAnswer = 5_000;
  delete globals.__reserved;
  t.after(() => {
    delete globals.__tenant;
    delete globals.__reserveAnswer;
    delete globals.__reserved;
  });

  const result = await module.handlePrivateUpload({
    body: {
      type: "blob.generate-presigned-url" as const,
      payload: { pathname: CUT, clientPayload: JSON.stringify({ fileName: "cut.mp4", __uploadBytes: 5_000 }), multipart: false },
    },
    request: new Request("https://example.test/upload", { method: "POST" }),
    onBeforeGenerateToken: async () => ({ maximumSizeInBytes: 1_000_000 }),
  });

  // The pathname rides along so the reservation is recorded for the delete that gives it back.
  assert.deepEqual(globals.__reserved, [
    { tenantId: "t_free", declaredBytes: 5_000, routeGrantBytes: 1_000_000, pathname: CUT },
  ]);
  const issued = (globalThis as { __issued?: Array<Record<string, unknown>> }).__issued ?? [];
  assert.equal(issued[0].maximumSizeInBytes, 5_000, "the signed token carries the reserved size");
  assert.equal(result.signed.urlOptions.maximumSizeInBytes, 5_000);
});

test("a full workspace's refusal stops the handshake before anything is signed", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  t.after(withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1"));
  const globals = globalThis as { __tenant?: unknown; __reserveRefuses?: boolean };
  globals.__tenant = { tenantId: "t_full" };
  globals.__reserveRefuses = true;
  t.after(() => {
    delete globals.__tenant;
    delete globals.__reserveRefuses;
  });

  await assert.rejects(
    module.handlePrivateUpload({
      body: body(CUT),
      request: new Request("https://example.test/upload", { method: "POST" }),
      onBeforeGenerateToken: async () => ({ maximumSizeInBytes: 1_000_000 }),
    }),
    { name: "UsageCapError" },
  );
  assert.equal((globalThis as { __issued?: unknown[] }).__issued, undefined, "nothing was signed");
});

test("a pathname another upload already holds is refused before storage is reserved or anything is signed", async (t) => {
  const { module, cleanup } = await load();
  t.after(cleanup);
  t.after(withEnv({ TREATMENT_BLOB_STORE_ID: "store_abc", TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY: "pk" }, "oidc-1"));
  const globals = globalThis as { __tenant?: unknown; __pathTaken?: boolean; __pathChecks?: unknown[]; __reserved?: unknown[] };
  globals.__tenant = { tenantId: "t_b" };
  globals.__pathTaken = true;
  delete globals.__pathChecks;
  delete globals.__reserved;
  t.after(() => {
    delete globals.__tenant;
    delete globals.__pathTaken;
    delete globals.__pathChecks;
    delete globals.__reserved;
  });

  await assert.rejects(
    module.handlePrivateUpload({
      body: body(CUT),
      request: new Request("https://example.test/upload", { method: "POST" }),
      onBeforeGenerateToken: async () => ({ maximumSizeInBytes: 1_000_000 }),
    }),
    { name: "UploadPathTakenError" },
  );
  assert.deepEqual(globals.__pathChecks, [{ tenantId: "t_b", pathname: CUT }], "the check ran for this workspace and pathname");
  assert.equal(globals.__reserved, undefined, "no storage was reserved");
  assert.equal((globalThis as { __issued?: unknown[] }).__issued, undefined, "nothing was signed");
});
