import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  COMPANY_DOCUMENT_HTML_HEADERS,
  companyDocumentShareExpiry,
  companyDocumentShareState,
  generateCompanyDocumentShareToken,
  sanitizeCompanyDocumentHtml,
} from "../../lib/company-documents";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("company document HTML strips active content and ships hardened response policy", () => {
  const dirty = `<base href="https://evil.test"><script>alert(1)</script><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">open</a><style>.x{background:url(javascript:alert(4))}</style><h1>Safe</h1>`;
  const clean = sanitizeCompanyDocumentHtml(dirty);
  assert.doesNotMatch(clean, /<script|<iframe|<base|onerror|javascript:/i);
  assert.match(clean, /<h1>Safe<\/h1>/);
  assert.equal(
    COMPANY_DOCUMENT_HTML_HEADERS["Cache-Control"],
    "private, no-store, max-age=0",
  );
  assert.match(COMPANY_DOCUMENT_HTML_HEADERS["X-Robots-Tag"], /noindex/);
  assert.match(
    COMPANY_DOCUMENT_HTML_HEADERS["Content-Security-Policy"],
    /script-src 'none'/,
  );
  assert.match(
    COMPANY_DOCUMENT_HTML_HEADERS["Content-Security-Policy"],
    /form-action 'none'/,
  );
});

test("share tokens have 256 bits of entropy and expiry/revocation fail closed", () => {
  const token = generateCompanyDocumentShareToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const now = new Date("2026-07-10T12:00:00.000Z");
  const expiry = companyDocumentShareExpiry("7d", now);
  assert.equal(expiry?.toISOString(), "2026-07-17T12:00:00.000Z");
  assert.equal(
    companyDocumentShareState({ revokedAt: null, expiresAt: now }, now),
    "expired",
  );
  assert.equal(
    companyDocumentShareState({ revokedAt: now, expiresAt: null }, now),
    "revoked",
  );
});

test("authenticated library APIs stay tenant wrapped and send only on request", async () => {
  const [preview, share, revoke, collection, detail] = await Promise.all([
    read("app/api/library/documents/[id]/preview/route.ts"),
    read("app/api/library/documents/[id]/share/route.ts"),
    read("app/api/library/shares/[shareId]/route.ts"),
    read("app/api/library/documents/route.ts"),
    read("app/api/library/documents/[id]/route.ts"),
  ]);
  for (const source of [preview, share, revoke, collection, detail])
    assert.match(source, /withTenantRoute\(/);
  assert.match(preview, /sanitizeCompanyDocumentHtml\(document\.html\)/);
  // The share used to be pinned as never sending. That recorded a fact about
  // outbound email being parked, not a rule about this route: the workspace's
  // own sender identity exists now and this path uses it. What must hold is
  // that it only sends when the caller asked and a recipient exists, that the
  // identity is tenant data rather than a literal, and that the response still
  // reports what really happened.
  assert.match(
    share,
    /parsed\.data\.sendEmail && Boolean\(parsed\.data\.recipientEmail\)/,
  );
  assert.ok(
    share.indexOf("rateLimitGuard(RATE_LIMITS.emailSend)") <
      share.indexOf("companyDocumentShare.create"),
  );
  assert.match(share, /resendSenderEmail/);
  assert.match(share, /RATE_LIMITS\.emailSend/);
  assert.match(share, /documentShareDelivery\(/);
  assert.doesNotMatch(share, /sent: true/);
  assert.match(revoke, /findFirst\(/);
  assert.match(revoke, /revokedAt: new Date\(\)/);
  // Was adminOnly. Filing a company document is the `documents` section's own
  // work; handing one to someone outside the workspace is the ADMIN_PATHS row
  // on /api/library/documents/*/share, which the share source above still has.
  assert.match(collection, /requireAdminUser\(/);
  assert.match(share, /adminOnly: true/);
  assert.match(detail, /companyDocumentShare\.updateMany/);
});
