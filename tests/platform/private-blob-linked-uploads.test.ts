// Linked uploads (lib/private-blob-paths.ts) replace the public Blob URLs that
// production could no longer mint. The read route is public, like the URL it
// replaces, so these pin what keeps that safe: only links/<uuid>/ keys are
// served, the bytes cannot run as a page on this origin, and a stored link
// round-trips to its store pathname for reads and deletes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import {
  isUploadPathname,
  linkedUploadHref,
  linkedUploadPathname,
  uploadPathname,
} from "../../lib/private-blob-paths";

const ID = "00000000-0000-4000-8000-000000000000";

test("pathnames are sanitized and each kind keeps to its prefix", () => {
  assert.equal(uploadPathname("linked", ID, "My Logo (final).PNG"), `links/${ID}/My-Logo-final-.PNG`);
  assert.equal(uploadPathname("proxied", ID, "../../w9.pdf"), `uploads/${ID}/w9.pdf`);
  assert.equal(uploadPathname("linked", ID, "..."), `links/${ID}/file`);
  assert.ok(isUploadPathname("linked", `links/${ID}/a.png`));
  assert.ok(!isUploadPathname("linked", `uploads/${ID}/a.png`));
  assert.ok(!isUploadPathname("proxied", `links/${ID}/a.png`));
  assert.ok(!isUploadPathname("linked", `links/${ID}/../w9/x.pdf`));
  assert.ok(!isUploadPathname("linked", `links/not-a-uuid/a.png`));
  assert.ok(!isUploadPathname("linked", `tenants/t1/brand/logo-abc.png`));
});

test("a stored link, relative or absolute, maps back to its pathname and nothing else does", () => {
  const pathname = `links/${ID}/logo.png`;
  const href = linkedUploadHref(pathname);
  assert.equal(href, `/api/uploads/file/${pathname}`);
  assert.equal(linkedUploadPathname(href), pathname);
  assert.equal(linkedUploadPathname(`https://production-engine.com${href}`), pathname);
  assert.equal(linkedUploadPathname("https://abc.public.blob.vercel-storage.com/logo-x.png"), null);
  assert.equal(linkedUploadPathname(`/api/uploads/file/uploads/${ID}/cut.mp4`), null, "a proxied key is not a link");
  assert.equal(linkedUploadPathname(`/api/uploads/file/links/${ID}/%2e%2e%2fx`), null);
  assert.equal(linkedUploadPathname(null), null);
  assert.equal(linkedUploadPathname("not a url"), null);
});

const GET_FIXTURE = `
export async function get(pathname, options) {
  globalThis.__gets.push({ pathname, options });
  const found = globalThis.__blobs[pathname];
  if (!found) return null;
  return {
    statusCode: 200,
    stream: new Blob([found.body]).stream(),
    headers: new Headers({ "content-length": String(found.body.length) }),
    blob: { contentType: found.type },
  };
}`;

async function loadRoute() {
  const directory = await mkdtemp(join(tmpdir(), "linked-upload-route-"));
  const compiled = await build({
    entryPoints: [resolve("app/api/uploads/file/[...path]/route.ts")],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "stubs", setup(builder) {
      builder.onResolve({ filter: /^@vercel\/blob$/ }, () => ({ path: "blob", namespace: "stub" }));
      builder.onResolve({ filter: /^@vercel\/oidc$/ }, () => ({ path: "oidc", namespace: "stub" }));
      builder.onResolve({ filter: /^@\/lib\/logger$/ }, () => ({ path: "logger", namespace: "stub" }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "next", namespace: "stub" }));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
        contents: {
          blob: GET_FIXTURE,
          oidc: `export async function getVercelOidcToken() { return "oidc-1"; }`,
          logger: `export const logError = () => {};`,
          next: `export const NextResponse = { json: (body, init) => Response.json(body, init) };`,
        }[args.path],
      }));
      builder.onResolve({ filter: /^@\/lib\// }, (args) => ({ path: resolve(`${args.path.slice(2)}.ts`) }));
    } }],
  });
  const modulePath = join(directory, "route.mjs");
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return { GET: (await import(pathToFileURL(modulePath).href)).GET, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test("the read route serves only linked keys, from the private store, sandboxed", async (t) => {
  const { GET, cleanup } = await loadRoute();
  t.after(cleanup);
  const saved = process.env.TREATMENT_BLOB_STORE_ID;
  process.env.TREATMENT_BLOB_STORE_ID = "store_abc";
  t.after(() => { if (saved === undefined) delete process.env.TREATMENT_BLOB_STORE_ID; else process.env.TREATMENT_BLOB_STORE_ID = saved; });
  const g = globalThis as unknown as { __gets: unknown[]; __blobs: Record<string, { body: string; type: string }> };
  g.__gets = [];
  g.__blobs = {
    [`links/${ID}/logo.svg`]: { body: "<svg/>", type: "image/svg+xml" },
    [`links/${ID}/still.png`]: { body: "png", type: "image/png" },
    [`links/${ID}/page.html`]: { body: "<script>1</script>", type: "text/html" },
    [`uploads/${ID}/cut.mp4`]: { body: "video", type: "video/mp4" },
  };
  const call = (path: string, query = "") =>
    GET(new Request(`https://example.test/api/uploads/file/${path}${query}`), { params: Promise.resolve({ path: path.split("/") }) });

  const svg = await call(`links/${ID}/logo.svg`);
  assert.equal(svg.status, 200);
  assert.equal(await svg.text(), "<svg/>");
  assert.match(svg.headers.get("content-security-policy") ?? "", /sandbox/);
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
  assert.match(svg.headers.get("content-disposition") ?? "", /^attachment/, "an SVG can carry <script>, so it never renders inline here");

  const png = await call(`links/${ID}/still.png`);
  assert.match(png.headers.get("content-disposition") ?? "", /^inline/, "a raster image still previews in the tab");
  assert.deepEqual((g.__gets[0] as { options: { storeId: string; access: string } }).options.storeId, "store_abc");

  const html = await call(`links/${ID}/page.html`);
  assert.match(html.headers.get("content-disposition") ?? "", /^attachment/, "a page never renders inline here");

  const download = await call(`links/${ID}/logo.svg`, "?download=1");
  assert.match(download.headers.get("content-disposition") ?? "", /^attachment/);

  const before = g.__gets.length;
  assert.equal((await call(`uploads/${ID}/cut.mp4`)).status, 404, "a proxied key is never served by link");
  assert.equal((await call("tenants/t1/w9/form.pdf")).status, 404);
  assert.equal(g.__gets.length, before, "refused keys never reach the store");

  assert.equal((await call(`links/${ID}/missing.png`)).status, 404);
});
