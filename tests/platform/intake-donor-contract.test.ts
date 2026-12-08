import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(path), "utf8");

test("intake persistence carries the donor multi-document contract", () => {
  const schema = read("prisma/schema.prisma");
  for (const field of [
    "uploadSessionId",
    "extractionStatus",
    "extractedTables",
    "qualityWarnings",
    "expiresAt",
    "inputDocuments",
    "outputDraft",
    "validationErrors",
    "failedAttempts",
    "latencyMs",
  ]) {
    assert.match(schema, new RegExp(`\\b${field}\\b`), field);
  }
  assert.match(schema, /enum IntakeExtractionStatus \{[\s\S]*CONSUMED/);
});

test("document extraction writes donor columns instead of manifest-only placeholders", () => {
  const route = read("app/api/scope-engine/intake-documents/extract/route.ts");
  assert.match(route, /uploadSessionId,/);
  assert.match(route, /extractedText: artifact\.text/);
  assert.match(route, /inputDocuments: json/);
  assert.match(route, /outputDraft: json\(extraction\.output\)/);
  assert.doesNotMatch(route, /CLONE-NOTE/);
});

test("brief creation verifies and consumes the exact extraction run", () => {
  const route = read("app/api/scope-engine/briefs/route.ts");
  assert.match(route, /inputDocumentIdsFromExtractionRun/);
  assert.match(route, /uploadSessionMatches/);
  assert.match(route, /status: "consumed"/);
  assert.match(route, /status: "CONSUMED"/);
  assert.match(route, /extractionRun\.outputDraft/);
  assert.doesNotMatch(route, /CLONE-NOTE/);
});
