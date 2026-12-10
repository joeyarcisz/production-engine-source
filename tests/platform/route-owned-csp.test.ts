/**
 * Some routes set a stricter Content-Security-Policy than the proxy's: shared
 * company documents run under `script-src 'none'`, uploaded files under a
 * sandbox. Next keeps a header the proxy set over the route's own, so the
 * proxy used to replace those with the looser public policy. It now leaves the
 * CSP to those routes, and still sets it everywhere else.
 *
 * The company document filter also used to run once, so stripping the inner
 * tag of "<scr<script>ipt>" rebuilt a working <script>. It now repeats until
 * nothing changes.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import proxy from "../../proxy";
import { sanitizeCompanyDocumentHtml } from "../../lib/company-documents";

function htmlRequest(path: string) {
  return new NextRequest(new URL(path, "https://production-engine.example"), {
    headers: { accept: "text/html" },
  });
}

const ROUTE_OWNED = [
  "/library/abc123token",
  "/api/library/documents/doc1/preview",
  "/api/uploads/file/links/abc/proposal.svg",
  "/api/production/projects/p1/files/f1/content",
  "/api/portal/projects/p1/files/f1/content",
  "/api/traffic/packages/pk1/file",
  "/f/sharetoken",
];

for (const path of ROUTE_OWNED) {
  test(`the proxy leaves the CSP to the route on ${path}`, async () => {
    const response = await proxy(htmlRequest(path));
    assert.equal(
      response.headers.get("Content-Security-Policy"),
      null,
      "the proxy must not overwrite the route's own policy",
    );
    // The baseline headers still apply.
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  });
}

test("the proxy still sets its CSP on ordinary public pages", async () => {
  for (const path of ["/", "/pricing", "/library"]) {
    const response = await proxy(htmlRequest(path));
    assert.ok(response.headers.get("Content-Security-Policy"), `expected a CSP on ${path}`);
  }
});

test("a split script tag does not survive the company document filter", () => {
  const inputs = [
    "<scr<script>ipt>alert(document.domain)</scr<script>ipt>",
    "<scr<scr<script>ipt>ipt>alert(1)</scr<scr<script>ipt>ipt>",
    "<ifr<iframe>ame src=x></ifr<iframe>ame>",
    '<img src=x o<script></script>nerror="alert(1)">',
  ];
  for (const input of inputs) {
    const output = sanitizeCompanyDocumentHtml(input);
    assert.doesNotMatch(output, /<script\b/i, `script tag survived: ${output}`);
    assert.doesNotMatch(output, /<iframe\b/i, `iframe tag survived: ${output}`);
    assert.doesNotMatch(output, /\son[a-z]+\s*=/i, `event handler survived: ${output}`);
  }
});

test("the filter leaves ordinary document HTML alone", () => {
  const html = '<h1 class="title">Rate card</h1><p style="color:#333">Day rate <strong>$1,200</strong></p>';
  assert.equal(sanitizeCompanyDocumentHtml(html), html);
});
