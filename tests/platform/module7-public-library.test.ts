import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { generateCompanyDocumentShareToken } from "../../lib/company-documents";
import { isCompanyDocumentShareToken } from "../../lib/public-tokens";

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("library token resolver is shape-gated, exact, unique, and minimal", async () => {
  const generated = generateCompanyDocumentShareToken();
  assert.equal(generated.length, 43);
  assert.equal(isCompanyDocumentShareToken(generated), true);
  assert.equal(isCompanyDocumentShareToken(`${generated}=`), false);
  assert.equal(isCompanyDocumentShareToken("a".repeat(43)), false);
  assert.equal(isCompanyDocumentShareToken("deadbeef".repeat(8)), false);
  const source = await read("lib/public-tokens.ts");
  const start = source.indexOf("export async function resolveCompanyDocumentShareToken");
  const resolver = source.slice(start);
  assert.ok(start >= 0);
  assert.match(resolver, /isCompanyDocumentShareToken\(token\)/);
  assert.match(resolver, /prismaUnsafe\.companyDocumentShare\.findUnique/);
  assert.match(resolver, /where: \{ token \}/);
  assert.match(resolver, /select: \{ id: true, tenantId: true, companyDocumentId: true \}/);
  assert.doesNotMatch(resolver, /include:/);
});

test("public library viewer re-enters tenant scope and enforces lifecycle", async () => {
  const source = await read("app/library/[token]/route.ts");
  assert.match(source, /resolveCompanyDocumentShareToken\(token\)/);
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  assert.match(source, /tenantId: resolved\.tenantId/);
  assert.match(source, /share\.revokedAt/);
  assert.match(source, /share\.expiresAt <= now/);
  assert.match(source, /companyDocument\.deletedAt/);
  assert.match(source, /companyName: true/);
  assert.match(source, /companyName = config\?\.companyName\?\.trim\(\) \|\| "Production Engine"/);
});

test("public library response is private and view tracking is atomic and conditional", async () => {
  const source = await read("app/library/[token]/route.ts");
  assert.match(source, /COMPANY_DOCUMENT_HTML_HEADERS/);
  assert.match(source, /sanitizeCompanyDocumentHtml\(share\.companyDocument\.html\)/);
  assert.match(source, /companyDocumentShare\.updateMany/);
  assert.match(source, /viewCount: \{ increment: 1 \}/);
  assert.match(source, /lastViewedAt: now/);
  assert.match(source, /revokedAt: null/);
  assert.match(source, /expiresAt: \{ gt: now \}/);
  assert.match(source, /tracked\.count !== 1/);
  assert.match(source, /catch \(error\)/);
  assert.match(source, /logError\(\{ route: "GET \/library\/\[token\]" \}/);
});
