// Pins the fixes for three holes found in the public-source security review
// (December 2026). Each test here fails on the code that shipped before them.
//
// 1. An uploaded SVG or HTML file opened inline on this origin, through a /f/
//    share link or a content route, and its script ran with the viewer's
//    session. Only types that cannot run script may open in the tab now.
// 2. The proposal page stamped the workspace nonce onto every <script> in a
//    member-attachable HTML file, and fell back to a server-side fetch of any
//    URL stored on the file row.
// 3. A password reset signed the user straight in, skipping the authenticator
//    code for accounts with two-step sign-in on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { dispositionFileName, isInlineSafeContentType } from "../../lib/inline-content-type";

test("only types that cannot run script open inline", () => {
  for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "video/mp4", "audio/mpeg", "text/plain; charset=utf-8", "text/markdown"]) {
    assert.ok(isInlineSafeContentType(type), `${type} may preview`);
  }
  for (const type of ["image/svg+xml", "text/html", "application/xhtml+xml", "text/xml", "application/javascript", "application/octet-stream", "", null, undefined]) {
    assert.ok(!isInlineSafeContentType(type), `${String(type)} must download`);
  }
  assert.equal(dispositionFileName('a"b\\c\r\nd.svg'), "abcd.svg");
  assert.equal(dispositionFileName("   "), "file");
});

const BLOB_STUB = `
export async function get(target) {
  globalThis.__gets.push(target);
  if (!/^https:\\/\\/[a-z0-9]+\\.(private|public)\\.blob\\.vercel-storage\\.com\\//.test(target) && !target.startsWith("uploads/")) {
    throw new Error("Invalid blob URL host");
  }
  const found = globalThis.__blobs[target];
  if (!found) return null;
  return {
    statusCode: 200,
    stream: new Blob([found.body]).stream(),
    headers: new Headers(),
    blob: { contentType: found.type, size: found.body.length, pathname: found.pathname },
  };
}`;

async function loadModule(entry: string) {
  const directory = await mkdtemp(join(tmpdir(), "security-high-fixes-"));
  const compiled = await build({
    entryPoints: [resolve(entry)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "stubs", setup(builder) {
      builder.onResolve({ filter: /^@vercel\/blob$/ }, () => ({ path: "blob", namespace: "stub" }));
      builder.onResolve({ filter: /^@vercel\/oidc$/ }, () => ({ path: "oidc", namespace: "stub" }));
      builder.onResolve({ filter: /^@\/lib\/logger$/ }, () => ({ path: "logger", namespace: "stub" }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "next", namespace: "stub" }));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
        contents: {
          blob: BLOB_STUB,
          oidc: `export async function getVercelOidcToken() { return "oidc-1"; }`,
          logger: `export const logError = () => {}; export const logWarn = () => {};`,
          next: `export const NextResponse = { json: (body, init) => Response.json(body, init), redirect: (url, status) => new Response(null, { status, headers: { location: String(url) } }) };`,
        }[args.path],
      }));
      builder.onResolve({ filter: /^@\/lib\// }, (args) => ({ path: resolve(`${args.path.slice(2)}.ts`) }));
    } }],
  });
  const modulePath = join(directory, "module.mjs");
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return { mod: await import(pathToFileURL(modulePath).href), cleanup: () => rm(directory, { recursive: true, force: true }) };
}

type Globals = { __gets: string[]; __blobs: Record<string, { body: string; type: string; pathname: string }> };

function withStore(t: { after: (fn: () => void) => void }) {
  const saved = process.env.TREATMENT_BLOB_STORE_ID;
  process.env.TREATMENT_BLOB_STORE_ID = "store_abc";
  t.after(() => { if (saved === undefined) delete process.env.TREATMENT_BLOB_STORE_ID; else process.env.TREATMENT_BLOB_STORE_ID = saved; });
}

test("the private file proxy never serves an SVG or HTML file inline", async (t) => {
  const { mod, cleanup } = await loadModule("lib/blob-proxy.ts");
  t.after(cleanup);
  withStore(t);
  const g = globalThis as unknown as Globals;
  g.__gets = [];
  const base = "https://abc.private.blob.vercel-storage.com/uploads/x";
  g.__blobs = {
    [`${base}/logo.svg`]: { body: "<svg><script>1</script></svg>", type: "image/svg+xml", pathname: "uploads/x/logo.svg" },
    [`${base}/deck.html`]: { body: "<script>1</script>", type: "text/html", pathname: "uploads/x/deck.html" },
    [`${base}/still.png`]: { body: "png", type: "image/png", pathname: "uploads/x/still.png" },
    [`${base}/call-sheet.pdf`]: { body: "pdf", type: "application/pdf", pathname: "uploads/x/call-sheet.pdf" },
  };
  const serve = (name: string, opts = {}) => mod.streamPrivateBlob(`${base}/${name}`, "test", opts) as Promise<Response>;

  const svg = await serve("logo.svg");
  assert.match(svg.headers.get("content-disposition") ?? "", /^attachment; filename="logo\.svg"/);
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
  assert.match(svg.headers.get("content-security-policy") ?? "", /sandbox/);

  const html = await serve("deck.html");
  assert.match(html.headers.get("content-disposition") ?? "", /^attachment/);

  assert.equal((await serve("still.png")).headers.get("content-disposition"), null, "a still previews in the tab");
  assert.equal((await serve("call-sheet.pdf")).headers.get("content-disposition"), null, "a PDF previews in the tab");
  assert.match((await serve("still.png", { fileName: "Still 1.png" })).headers.get("content-disposition") ?? "", /^attachment; filename="Still 1\.png"/);
});

test("proposal HTML loses every script and keeps its styles", async () => {
  const { applyProposalNonce, stripProposalScripts } = await import("../../lib/project-proposal-serve");
  const attack = [
    "<style>h1{color:red}</style>",
    "<script>steal()</script>",
    '<script src="/api/production/projects/p/files/f/content"></script>',
    "<scr<script>ipt>steal()</scr<script>ipt>",
    "<SCRIPT type=module>steal()</SCRIPT >",
    "<h1>Proposal</h1>",
  ].join("");
  const stamped = applyProposalNonce(attack, "abc123");
  assert.doesNotMatch(stamped, /<\/?script/i, "no script tag survives, nested or not");
  assert.doesNotMatch(stamped, /<script[^>]*nonce/i);
  assert.match(stamped, /<style nonce="abc123">h1\{color:red\}<\/style>/);
  assert.match(stamped, /<h1>Proposal<\/h1>/);
  assert.doesNotMatch(stripProposalScripts("<scr<scr<script>ipt>ipt>x"), /<script/i);

  for (const file of ["harbor-pine/harbor-pine-proposal.html", "mesquite-main/proposal.html", "ridgeline/ridgeline-proposal.html"]) {
    const shipped = readFileSync(`public/example-project/${file}`, "utf8");
    assert.equal(stripProposalScripts(shipped), shipped, `${file} has no script to lose`);
  }
});

test("the proposal reader never fetches an outside link from the server", async (t) => {
  const { mod, cleanup } = await loadModule("lib/project-proposal-serve.ts");
  t.after(cleanup);
  withStore(t);
  const g = globalThis as unknown as Globals;
  g.__gets = [];
  g.__blobs = {
    "https://abc.private.blob.vercel-storage.com/uploads/p/proposal.html": { body: "<h1>Blob</h1>", type: "text/html", pathname: "uploads/p/proposal.html" },
  };
  const fetched: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    fetched.push(String(input instanceof Request ? input.url : input));
    return new Response("<h1>Example</h1>", { status: 200 });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const read = mod.readProposalBlob as (blobUrl: string, requestUrl: string) => Promise<string | null>;
  const page = "https://production-engine.com/app/production/projects/p/proposal";

  assert.equal(await read("http://169.254.169.254/latest/meta-data/", page), null);
  assert.equal(await read("http://127.0.0.1:5432/", page), null);
  assert.equal(await read("https://attacker.example/proposal.html", page), null);
  assert.equal(await read("/api/production/projects/p/files/f/content", page), null);
  assert.equal(await read("/example-project/../api/x.html", page), null);
  assert.deepEqual(fetched, [], "no outside or arbitrary path is fetched");

  assert.equal(await read("https://abc.private.blob.vercel-storage.com/uploads/p/proposal.html", page), "<h1>Blob</h1>");
  assert.equal(await read("/example-project/ridgeline/ridgeline-proposal.html", page), "<h1>Example</h1>");
  assert.deepEqual(fetched, ["https://production-engine.com/example-project/ridgeline/ridgeline-proposal.html"]);
});

test("a password reset never signs in past two-step sign-in", () => {
  const route = readFileSync("app/api/auth/set-password/route.ts", "utf8");
  const mfaCheck = route.indexOf("await isMfaEnabled(updated.id)");
  const session = route.indexOf("await issueSession(");
  assert.ok(mfaCheck > 0, "the reset route checks for two-step sign-in");
  assert.ok(session > mfaCheck, "the check runs before any session is issued");
  const mfaBranch = route.slice(mfaCheck, route.indexOf("}", mfaCheck) + 1);
  assert.match(mfaBranch, /redirect: "\/sign-in\?reset=mfa"/);
  assert.doesNotMatch(mfaBranch, /cookies\.set|SESSION_COOKIE/, "the MFA branch sets no session cookie");
  const signIn = readFileSync("app/sign-in/[[...sign-in]]/page.tsx", "utf8");
  assert.match(signIn, /query\.reset === "mfa"/);
});
