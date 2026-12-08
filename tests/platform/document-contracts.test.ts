import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const schema = readFileSync(path.join(root, "prisma/schema.prisma"), "utf8");
const migration = readFileSync(path.join(root, "prisma/migrations/20260716000000_documents_clone_m6/migration.sql"), "utf8");

test("document schema is tenant-scoped and cents-native", () => {
  for (const model of ["DocumentTemplate", "Document", "Signature", "CrewInvoice", "DealMemo", "StartworkPacket"]) {
    const block = schema.match(new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
    assert.match(block, /tenantId\s+String/, `${model} must carry tenantId`);
  }
  const memo = schema.match(/model DealMemo \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(memo, /rateCents\s+Int\?/);
  assert.doesNotMatch(memo, /\brate\s+Float/);
});

test("document public token is the only global document unique", () => {
  assert.match(schema, /token\s+String\s+@unique/);
  assert.match(schema, /@@unique\(\[tenantId, slug\]\)/);
  assert.match(schema, /@@unique\(\[tenantId, documentId\]\)/);
});

test("module 6 migration is additive and creates every lifecycle table", () => {
  assert.doesNotMatch(migration, /DROP\s+(?:TABLE|COLUMN)/i);
  for (const table of ["DocumentTemplate", "Document", "Signature", "CrewInvoice", "DealMemo", "StartworkPacket"]) {
    assert.match(migration, new RegExp(`CREATE TABLE "${table}"`));
  }
});
