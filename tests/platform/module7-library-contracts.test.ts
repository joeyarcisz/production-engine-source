import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const schema = readFileSync(path.join(root, "prisma/schema.prisma"), "utf8");
const migration = readFileSync(path.join(root, "prisma/migrations/20260717000000_library_clone_m7/migration.sql"), "utf8");

test("company library models are tenant scoped with bounded uniques", () => {
  for (const model of ["CompanyDocument", "CompanyDocumentShare"]) {
    const block = schema.match(new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
    assert.match(block, /tenantId\s+String/);
  }
  assert.match(schema, /@@unique\(\[tenantId, slug\]\)/);
  assert.match(schema, /token\s+String\s+@unique/);
});

test("library migration is additive", () => {
  assert.doesNotMatch(migration, /DROP\s+(?:TABLE|COLUMN)/i);
  assert.match(migration, /CREATE TABLE "CompanyDocument"/);
  assert.match(migration, /CREATE TABLE "CompanyDocumentShare"/);
});

test("rate catalog remains an earned existing surface", () => {
  const nav = readFileSync(path.join(root, "lib/app-nav.ts"), "utf8");
  const catalog = readFileSync(path.join(root, "app/app/estimates/catalog/page.tsx"), "utf8");
  assert.match(nav, /Estimates/);
  assert.match(catalog, /Catalog/);
});
