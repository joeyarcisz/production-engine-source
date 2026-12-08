import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("opportunity persistence keeps donor company owner and priority fields", async () => {
  const [schema, migration, listRoute, detailRoute] = await Promise.all([
    read("prisma/schema.prisma"),
    read("prisma/migrations/20260812000000_opportunity_field_parity/migration.sql"),
    read("app/api/people/opportunities/route.ts"),
    read("app/api/people/opportunities/[id]/route.ts"),
  ]);
  assert.match(schema, /model Opportunity \{[\s\S]*?company\s+String\?/);
  assert.match(schema, /model Opportunity \{[\s\S]*?owner\s+String\?/);
  assert.match(schema, /model Opportunity \{[\s\S]*?priority\s+String\?/);
  for (const field of ["company", "owner", "priority"]) {
    assert.match(migration, new RegExp(`ADD COLUMN "${field}" TEXT`));
    assert.match(listRoute, new RegExp(`${field}: body\\.${field}`));
    assert.match(detailRoute, new RegExp(`body\\.${field}`));
  }
});

test("pipeline pages render persisted opportunity ownership fields", async () => {
  const [listPage, detailPage] = await Promise.all([
    read("app/app/pipeline/page.tsx"),
    read("app/app/pipeline/[id]/page.tsx"),
  ]);
  for (const source of [listPage, detailPage]) {
    assert.match(source, /company: opportunity\.company/);
    assert.match(source, /owner: opportunity\.owner/);
    assert.match(source, /priority: opportunity\.priority/);
    assert.doesNotMatch(source, /owner: null/);
    assert.doesNotMatch(source, /priority: null/);
  }
});

test("DPR wrap uses the live actualization materializer without a deferred seam", async () => {
  const source = await read("app/api/shoot/dprs/[id]/wrap/route.ts");
  assert.match(source, /materializeDprActualizations\(id\)/);
  assert.doesNotMatch(source, /no-op stub|module 4 deferred/);
});
