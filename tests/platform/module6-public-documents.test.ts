import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  getPublicDocumentAccess,
  isPublicDocumentExpired,
} from "../../lib/public-document-access";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const external = { isExternal: true };

test("public document lifecycle permits only external readable and signable states", () => {
  const now = new Date("2026-07-10T12:00:00.000Z");
  assert.deepEqual(getPublicDocumentAccess({ status: "SENT", template: external }, "view", now), { allowed: true });
  assert.deepEqual(getPublicDocumentAccess({ status: "VIEWED", template: external }, "sign", now), { allowed: true });
  assert.deepEqual(getPublicDocumentAccess({ status: "COMPLETED", template: external }, "view", now), { allowed: true });
  assert.deepEqual(getPublicDocumentAccess({ status: "COMPLETED", template: external }, "sign", now), {
    allowed: false,
    reason: "not-signable",
  });
  assert.deepEqual(getPublicDocumentAccess({ status: "DRAFT", template: external }, "view", now), {
    allowed: false,
    reason: "draft",
  });
  assert.deepEqual(getPublicDocumentAccess({ status: "SENT", template: { isExternal: false } }, "view", now), {
    allowed: false,
    reason: "internal-template",
  });
  assert.deepEqual(getPublicDocumentAccess({ status: "CANCELLED", template: external }, "sign", now), {
    allowed: false,
    reason: "cancelled",
  });
});

test("expiry is enforced at the exact boundary and explicit EXPIRED always wins", () => {
  const now = new Date("2026-07-10T12:00:00.000Z");
  assert.equal(isPublicDocumentExpired({ status: "SENT", expiresAt: now }, now), true);
  assert.equal(
    isPublicDocumentExpired({ status: "SENT", expiresAt: "2026-07-10T12:00:00.001Z" }, now),
    false,
  );
  assert.equal(isPublicDocumentExpired({ status: "EXPIRED", expiresAt: null }, now), true);
});

test("document resolver is shape-gated, exact, unique, and returns only tenant coordinates", async () => {
  const source = await read("lib/public-tokens.ts");
  const resolver = source.slice(source.indexOf("export async function resolveDocumentToken"));
  assert.match(resolver, /W9_TOKEN_RE\.test\(token\)/);
  assert.match(resolver, /prismaUnsafe\.document\.findUnique/);
  assert.match(resolver, /where: \{ token \}/);
  assert.match(resolver, /select: \{ id: true, tenantId: true \}/);
  assert.doesNotMatch(resolver, /include:/);
});

test("signing re-enters token tenant and atomically captures the complete audit", async () => {
  const source = await read("app/api/doc/[token]/sign/route.ts");
  assert.match(source, /resolveDocumentToken\(token\)/);
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  assert.match(source, /rateLimitGuard\(RATE_LIMITS\.signature\)/);
  assert.match(source, /prisma\.\$transaction\(async \(tx\)/);
  assert.match(source, /status: \{ in: \["SENT", "VIEWED"\] \}/);
  assert.match(source, /status: "COMPLETED"/);
  assert.match(source, /tenantId: resolved\.tenantId/);
  assert.match(source, /signerIP/);
  assert.match(source, /userAgent/);
  assert.match(source, /agreedAt: completedAt/);
  assert.match(source, /claimed\.count !== 1/);
  assert.match(source, /error\.code === "P2002"/);
});

test("public viewer applies tenant branding and lifecycle transitions without exposing drafts", async () => {
  const source = await read("app/d/[token]/page.tsx");
  assert.match(source, /resolveDocumentToken\(token\)/);
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  // Branding comes from the shared helper, which sanitizes logoUrl and
  // accentColor before they reach the DOM. The page must never select the raw
  // tenantConfig.primaryColor and write it into a CSS custom property itself.
  assert.match(source, /import \{ getWorkspaceBrand, brandPageMetadata \} from "@\/lib\/tenant-branding"/);
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}, \(\) =>\s*getWorkspaceBrand\(\),?\s*\)/);
  assert.match(source, /getWorkspaceBrand\(\),\s*\]\)/);
  assert.doesNotMatch(source, /primaryColor: true/);
  assert.match(source, /status: "VIEWED"/);
  assert.match(source, /status: "EXPIRED"/);
  // The signing affordance moved from SignatureClickwrap (name + checkbox only)
  // to PublicDocumentForm, which also collects the template's declared signer
  // fields. The guarantee this line protects is unchanged: the public page must
  // mount a real signing surface bound to the token.
  assert.match(source, /PublicDocumentForm/);
  assert.match(source, /token=\{token\}/);
  assert.match(source, /notFound\(\)/);
});
