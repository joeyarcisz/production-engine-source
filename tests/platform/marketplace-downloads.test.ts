import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT, decodeJwt } from "jose";
import { readFileSync } from "node:fs";
import {
  captureDownload, serveDownload, signDownloadGrant, verifyDownloadGrant,
  downloadBlobKey, DOWNLOAD_GRANT_SECONDS,
} from "@/lib/marketplace/download-access";
import { MARKETPLACE_DOWNLOADS, getMarketplaceDownload } from "@/lib/marketplace/downloads";

const secret = "test-marketplace-download-secret-32-characters";
const now = 1_800_000_000;
const origin = "https://production-engine.com";
function request(body: unknown = { email: " Producer@Example.com ", slug: "call-sheet" }, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/marketing/downloads`, {
    method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });
}
function fixture() {
  const events: string[] = [];
  const leads: { email: string; slug: string }[] = [];
  const deps = {
    secret: () => { events.push("secret"); return secret; },
    throttle: async () => ({ blocked: false as const, ip: "test" }),
    readPdf: async () => { events.push("file"); return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("%PDF-test")); controller.close(); }, cancel() { events.push("cancel"); } }); },
    captureLead: async (email: string, slug: string) => { events.push("capture"); leads.push({ email, slug }); },
  };
  return { deps, events, leads };
}

test("registry has only the three original PDFs with immutable v1 keys", () => {
  assert.deepEqual(MARKETPLACE_DOWNLOADS.map((entry) => [entry.slug, entry.pages, entry.orientation]), [
    ["call-sheet", 2, "portrait"], ["budget-top-sheet", 1, "portrait"], ["shot-list", 1, "landscape"],
  ]);
  for (const entry of MARKETPLACE_DOWNLOADS) assert.equal(downloadBlobKey(entry.slug), `marketplace/templates/v1/${entry.filename}`);
  assert.equal(getMarketplaceDownload("../../secret"), undefined);
  assert.match(getMarketplaceDownload("budget-top-sheet")!.summary, /manual.*No automatic totals/);
});

test("grants are email-free and enforce signature, exact expiry, slug and purpose", async () => {
  const token = await signDownloadGrant("call-sheet", secret, now);
  assert.deepEqual(decodeJwt(token), { purpose: "marketplace-download", slug: "call-sheet", iat: now, exp: now + 900 });
  assert.equal(await verifyDownloadGrant(token, "call-sheet", secret, now), true);
  assert.equal(await verifyDownloadGrant(token, "call-sheet", secret, now + 899), true);
  assert.equal(await verifyDownloadGrant(token, "call-sheet", secret, now + DOWNLOAD_GRANT_SECONDS), false);
  assert.equal(await verifyDownloadGrant(token, "shot-list", secret, now), false);
  assert.equal(await verifyDownloadGrant(token, "call-sheet", "different-secret", now), false);
  const parts = token.split(".");
  parts[1] = Buffer.from(JSON.stringify({ ...decodeJwt(token), slug: "shot-list" })).toString("base64url");
  assert.equal(await verifyDownloadGrant(parts.join("."), "shot-list", secret, now), false);
  for (const payload of [
    { purpose: "session", slug: "call-sheet", iat: now, exp: now + 900 },
    { purpose: "marketplace-download", slug: "call-sheet", iat: now },
    { purpose: "marketplace-download", slug: "call-sheet", iat: now, exp: now + 3600 },
  ]) {
    const wrong = await new SignJWT(payload).setProtectedHeader({ alg: "HS256", typ: "JWT" }).sign(new TextEncoder().encode(secret));
    assert.equal(await verifyDownloadGrant(wrong, "call-sheet", secret, now), false);
  }
});

test("capture normalizes email, checks file first, saves before exposing a grant", async () => {
  const { deps, events, leads } = fixture();
  const response = await captureDownload(request(), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(events, ["secret", "file", "cancel", "capture"]);
  assert.deepEqual(leads, [{ email: "producer@example.com", slug: "call-sheet" }]);
  const body = await response.json();
  assert.equal(body.expiresIn, 900);
  assert.ok(body.downloadUrl.startsWith("/api/marketing/downloads/call-sheet?grant="));
  assert.equal(JSON.stringify(body).includes("producer"), false);
  const token = new URL(body.downloadUrl, origin).searchParams.get("grant")!;
  assert.equal(await verifyDownloadGrant(token, "call-sheet", secret), true);
});

test("invalid email, slug, malformed JSON and excess bodies cannot capture or unlock", async () => {
  const { deps, leads } = fixture();
  for (const input of [
    { email: "bad", slug: "call-sheet" }, { email: "a@example.com", slug: "../private" },
    { slug: "shot-list" }, { email: "a@example.com", slug: "call-sheet", unexpected: true },
  ]) {
    const response = await captureDownload(request(input), deps);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).downloadUrl, undefined);
  }
  const huge = await captureDownload(request({ email: "x".repeat(3000), slug: "shot-list" }), deps);
  assert.equal(huge.status, 413); // Actual stream bound, without Content-Length.
  const declared = await captureDownload(request({}, { "content-length": "99999" }), deps);
  assert.equal(declared.status, 413);
  const malformed = new Request(`${origin}/api/marketing/downloads`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: "{" });
  assert.equal((await captureDownload(malformed, deps)).status, 400);
  assert.deepEqual(leads, []);
});

test("cross-origin, absent origin, wrong content type and throttled posts fail closed", async () => {
  const { deps, leads } = fixture();
  for (const headers of <Record<string, string>[]>[{ origin: "https://other.example" }, { origin: "" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await captureDownload(request(undefined, headers), deps)).status, 403);
  }
  assert.equal((await captureDownload(request(undefined, { "content-type": "text/plain" }), deps)).status, 415);
  const response = await captureDownload(request(), { ...deps, throttle: async () => ({ blocked: true, response: new Response("Limited", { status: 429 }) }) });
  assert.equal(response.status, 429);
  assert.deepEqual(leads, []);
});

test("missing file or signing/storage configuration prevents capture; failed capture never unlocks", async () => {
  for (const failure of ["missing", "storage", "secret", "capture"] as const) {
    const { deps, leads } = fixture();
    const response = await captureDownload(request(), {
      ...deps,
      secret: () => { if (failure === "secret") throw new Error("unconfigured"); return secret; },
      readPdf: async () => {
        if (failure === "missing") return null;
        if (failure === "storage") throw new Error("unconfigured");
        return deps.readPdf();
      },
      captureLead: async (email, slug) => {
        if (failure === "capture") throw new Error("database unavailable");
        await deps.captureLead(email, slug);
      },
    });
    assert.equal(response.status, 503, failure);
    assert.equal((await response.json()).downloadUrl, undefined, failure);
    assert.deepEqual(leads, [], failure);
  }
});

test("GET rejects invalid grants before reading files and streams only a private PDF attachment", async () => {
  const { deps, events } = fixture();
  const invalid = await serveDownload(new Request(`${origin}/api/marketing/downloads/shot-list?grant=bad`), "shot-list", deps);
  assert.equal(invalid.status, 403);
  assert.equal(events.includes("file"), false);
  assert.equal((await serveDownload(new Request(origin), "unknown", deps)).status, 404);
  const token = await signDownloadGrant("shot-list", secret);
  const req = new Request(`${origin}/api/marketing/downloads/shot-list?grant=${token}`);
  const response = await serveDownload(req, "shot-list", deps);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="shot-list.pdf"');
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("location"), null);
  assert.equal(await response.text(), "%PDF-test");
  assert.equal((await serveDownload(req, "shot-list", { ...deps, readPdf: async () => null })).status, 503);
});

test("production seam uses platform capture and explicit private Blob get with no fallback", () => {
  const source = readFileSync("lib/marketplace/download-access.ts", "utf8");
  assert.match(source, /prisma\.marketingLead\.create/);
  assert.match(source, /source: `marketplace_download:\$\{slug\}`/);
  assert.match(source, /get\(downloadBlobKey\(slug\), \{ access: "private", \.\.\.\(await privateBlobAuth\(\)\) \}\)/);
  assert.doesNotMatch(source, /sendEmail|subscribe|redirect\(/);
  const page = readFileSync("app/marketplace/downloads/[slug]/download-form.tsx", "utf8");
  assert.match(page, /This does not subscribe you to marketing emails/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /role="alert"/);
  assert.match(page, /href="\/privacy"/);
  assert.doesNotMatch(page, /window\.location\s*=|router\.push/);
  for (const file of ["lib/marketing-sitemap.ts", "app/marketplace/page.tsx"]) assert.match(readFileSync(file, "utf8"), /MARKETPLACE_DOWNLOADS\.map/);
});
