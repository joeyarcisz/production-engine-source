import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("Document Creator runtime calls resolve to tenant-scoped routes", () => {
  const duplicates = read(
    "app/api/documents/crew-invoice-duplicates/route.ts",
  );
  const recommendations = read(
    "app/api/documents/brain-recommendations/route.ts",
  );
  for (const route of [duplicates, recommendations]) {
    assert.match(route, /authorizeRequest/);
    assert.match(route, /withTenantRoute/);
    assert.doesNotMatch(route, /prismaUnsafe/);
  }
  assert.match(duplicates, /crewInvoice\.findMany/);
  assert.match(duplicates, /document: \{ projectId \}/);
  assert.match(recommendations, /writeMode: "read_only"/);
  assert.match(recommendations, /queryMode: chunks\.length/);
});

test("optional document intelligence fails soft without hiding document creation", () => {
  const kb = read("lib/production-documents-kb.ts");
  assert.match(kb, /if \(!database\) return \[\]/);
  assert.match(kb, /return keyword\.slice\(0, topK\)/);
  assert.match(kb, /production_documents_chunks/);
  assert.doesNotMatch(kb, /tenant_id/);
});
