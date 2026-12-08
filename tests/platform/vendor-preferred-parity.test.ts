import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(file, "utf8");

test("Vendor stores GLM's preferred flag", () => {
  const schema = read("prisma/schema.prisma");
  const vendor = schema.slice(
    schema.indexOf("model Vendor {"),
    schema.indexOf("model Location {"),
  );
  assert.match(vendor, /preferred\s+Boolean\s+@default\(false\)/);
  assert.match(
    read("prisma/migrations/20260911000000_vendor_preferred/migration.sql"),
    /ADD COLUMN "preferred" BOOLEAN NOT NULL DEFAULT false/,
  );
});

test("Vendor APIs accept preferred and donor reads use it", () => {
  assert.match(
    read("app/api/vendors/route.ts"),
    /preferred: z\.boolean\(\)\.optional\(\)/,
  );
  assert.match(
    read("app/api/vendors/[id]/route.ts"),
    /preferred: z\.boolean\(\)\.optional\(\)/,
  );
  const list = read("app/app/vendors/page.tsx");
  assert.match(list, /\{ preferred: "desc" \}/);
  // The header count also leaves the example vendors out; it must still
  // count by the preferred flag.
  assert.match(list, /vendor\.count\(\{ where: \{ preferred: true[,\s}]/);
  assert.doesNotMatch(list, /preferredTotal = 0|preferred: false/);
  assert.match(
    read("app/app/vendors/[id]/page.tsx"),
    /preferred: rawVendor\.preferred/,
  );
});

test("Money Summary restores donor preferred vendor ordering and display", () => {
  const summary = read("app/app/financials/page.tsx");
  assert.match(
    summary,
    /orderBy: \[\{ preferred: "desc" \}, \{ updatedAt: "desc" \}\]/,
  );
  assert.match(summary, /preferred: true/);
  assert.match(summary, /vendor\.preferred \? "Preferred" : "Available"/);
});
