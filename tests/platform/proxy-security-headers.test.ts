/**
 * Baseline security headers must land on every response the proxy hands
 * back: public pages, the sign-in redirect, and the protected-API 401. Also
 * covers the CSP frame-ancestors choice, which stays at 'self' (not 'none')
 * because app/app/library/[id]/page.tsx legitimately iframes
 * /api/library/documents/[id]/preview on this same origin.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import proxy from "../../proxy";

function request(path: string, init?: { headers?: Record<string, string> }) {
  return new NextRequest(new URL(path, "https://production-engine.example"), {
    headers: { accept: "text/html", ...init?.headers },
  });
}

test("a public page response carries the baseline security headers", async () => {
  const response = await proxy(request("/"));
  assert.equal(
    response.headers.get("Strict-Transport-Security"),
    "max-age=63072000; includeSubDomains; preload",
  );
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(
    response.headers.get("Referrer-Policy"),
    "strict-origin-when-cross-origin",
  );
  assert.equal(response.headers.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(
    response.headers.get("Permissions-Policy"),
    "camera=(), microphone=(), geolocation=()",
  );
});

test("the CSP keeps frame-ancestors 'self', not 'none', for the same-origin library preview iframe", async () => {
  const response = await proxy(request("/"));
  const csp = response.headers.get("Content-Security-Policy");
  assert.ok(csp, "expected a CSP header on a public HTML document request");
  assert.match(csp!, /frame-ancestors 'self'/);
  assert.doesNotMatch(csp!, /frame-ancestors 'none'/);
});

test("the sign-in redirect for an unauthenticated protected page carries the baseline headers", async () => {
  const response = await proxy(request("/app"));
  assert.equal(response.status, 307);
  assert.equal(
    response.headers.get("Strict-Transport-Security"),
    "max-age=63072000; includeSubDomains; preload",
  );
  assert.equal(response.headers.get("X-Frame-Options"), "SAMEORIGIN");
});

test("the 401 for an unauthenticated protected API call carries the baseline headers", async () => {
  const response = await proxy(request("/api/app/whoami"));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(
    response.headers.get("Permissions-Policy"),
    "camera=(), microphone=(), geolocation=()",
  );
});
