import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("crew sourcing restores donor availability-window reads", async () => {
  const source = await read("lib/crew-sourcing.ts");
  assert.match(source, /prisma\.avail\.findMany/);
  assert.match(source, /startDate: \{ lte: to \}/);
  assert.match(source, /endDate: \{ gte: from \}/);
  assert.doesNotMatch(source, /const rows:[\s\S]*?=\s*\[\]/);
});

test("availability persistence is tenant scoped and linked to crew and cast", async () => {
  const [schema, registry, migration] = await Promise.all([
    read("prisma/schema.prisma"),
    read("lib/model-registry.ts"),
    read("prisma/migrations/20260811000000_crew_availability_parity/migration.sql"),
  ]);
  assert.match(schema, /model Avail \{[\s\S]*?tenantId\s+String/);
  assert.match(schema, /crewMember\s+CrewMember\?/);
  assert.match(schema, /castMember\s+CastMember\?/);
  assert.match(registry, /"Avail"/);
  assert.match(migration, /CREATE TABLE "Avail"/);
  assert.match(migration, /"tenantId" TEXT NOT NULL/);
});
