/**
 * check:migration-drops guards the two-deploy trap: `vercel-build` runs
 * `prisma migrate deploy` before the new code serves, so a migration that
 * drops a table/column the previously-deployed code still selects 500s
 * ("column does not exist") until the new deploy goes Ready. PR #941
 * (commit 91996e77) shipped exactly that shape for
 * Deliverable.currentReviewRound and DeliverableReview.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  stripSqlComments,
  parseMigrationHazards,
  parseSchemaMap,
  evaluateHazard,
  findEscapeHatch,
} from "../../scripts/check-migration-drops.mjs";

test("strips SQL line comments and block comments before parsing", () => {
  const sql = [
    "-- DROP TABLE \"Fake\";",
    "ALTER TABLE \"Real\" DROP COLUMN \"c\";",
    "/* also DROP TABLE \"Fake2\"; */",
  ].join("\n");
  const cleaned = stripSqlComments(sql);
  assert.ok(!cleaned.includes("Fake"));
  assert.ok(!cleaned.includes("Fake2"));
  assert.ok(cleaned.includes("Real"));
});

test("comments containing DROP are not counted as hazards", () => {
  const sql = '-- DROP TABLE "Ghost";\nSELECT 1;';
  const cleaned = stripSqlComments(sql);
  const hazards = parseMigrationHazards(cleaned);
  assert.deepEqual(hazards, []);
});

test("Prisma's real DROP COLUMN shape (Deliverable.currentReviewRound)", () => {
  const sql = 'ALTER TABLE "Deliverable" DROP COLUMN "currentReviewRound";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "column", table: "Deliverable", column: "currentReviewRound" }]);
});

test("Prisma's real DROP TABLE shape (DeliverableReview)", () => {
  const sql = 'DROP TABLE "DeliverableReview";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "table", table: "DeliverableReview" }]);
});

test("multi-action ALTER TABLE reports each dropped column", () => {
  const sql = 'ALTER TABLE "X" DROP COLUMN "a", DROP COLUMN "b";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [
    { kind: "column", table: "X", column: "a" },
    { kind: "column", table: "X", column: "b" },
  ]);
});

test("IF EXISTS on both DROP TABLE and DROP COLUMN is tolerated", () => {
  const sql = [
    'DROP TABLE IF EXISTS "X";',
    'ALTER TABLE "Y" DROP COLUMN IF EXISTS "c";',
  ].join("\n");
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [
    { kind: "table", table: "X" },
    { kind: "column", table: "Y", column: "c" },
  ]);
});

test("schema-qualified table names resolve to the bare table", () => {
  const sql = 'ALTER TABLE "public"."X" DROP COLUMN "c";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "column", table: "X", column: "c" }]);
});

test("RENAME COLUMN is a hazard on the OLD column name", () => {
  const sql = 'ALTER TABLE "X" RENAME COLUMN "a" TO "b";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "column", table: "X", column: "a" }]);
});

test("RENAME TO is a hazard on the OLD table name", () => {
  const sql = 'ALTER TABLE "X" RENAME TO "Y";';
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "table", table: "X" }]);
});

test("bare (unquoted) identifiers are parsed the same as quoted ones", () => {
  const sql = "ALTER TABLE X DROP COLUMN c;";
  const hazards = parseMigrationHazards(stripSqlComments(sql));
  assert.deepEqual(hazards, [{ kind: "column", table: "X", column: "c" }]);
});

test("parseSchemaMap resolves @@map and @map", () => {
  const schema = `
model Foo {
  id   String @id
  bar  String @map("legacy_bar")

  @@map("foo_table")
}
`;
  const map = parseSchemaMap(schema);
  assert.ok(map.has("foo_table"));
  assert.ok(map.get("foo_table").columns.has("legacy_bar"));
  assert.ok(!map.get("foo_table").columns.has("bar"));
});

test("@ignore on a field marks that column ignored", () => {
  const schema = `
model Foo {
  id   String @id
  bar  String @ignore
}
`;
  const map = parseSchemaMap(schema);
  assert.equal(map.get("Foo").columns.get("bar").ignored, true);
});

test("@@ignore on a model marks the whole table ignored", () => {
  const schema = `
model Foo {
  id  String @id
  bar String

  @@ignore
}
`;
  const map = parseSchemaMap(schema);
  assert.equal(map.get("Foo").ignored, true);
});

test("relation fields are not treated as columns", () => {
  const schema = `
model Bar {
  id String @id
}

model Foo {
  id     String @id
  barId  String
  bar    Bar    @relation(fields: [barId], references: [id])
}
`;
  const map = parseSchemaMap(schema);
  assert.ok(map.get("Foo").columns.has("barId"));
  assert.ok(!map.get("Foo").columns.has("bar"));
});

test("evaluateHazard fails a drop the base schema still maps", () => {
  const schema = `
model Foo {
  id  String @id
  bar String
}
`;
  const map = parseSchemaMap(schema);
  const failure = evaluateHazard({ kind: "column", table: "Foo", column: "bar" }, map);
  assert.deepEqual(failure, { table: "Foo", column: "bar" });
});

test("evaluateHazard passes a drop of something not in the base schema", () => {
  const schema = `
model Foo {
  id String @id
}
`;
  const map = parseSchemaMap(schema);
  const failure = evaluateHazard({ kind: "column", table: "Foo", column: "gone" }, map);
  assert.equal(failure, null);
});

test("evaluateHazard passes an @ignore'd column and an @@ignore'd table", () => {
  const schema = `
model Foo {
  id  String @id
  bar String @ignore

  @@map("foo_table")
}

model Baz {
  id String @id

  @@ignore
}
`;
  const map = parseSchemaMap(schema);
  assert.equal(evaluateHazard({ kind: "column", table: "foo_table", column: "bar" }, map), null);
  assert.equal(evaluateHazard({ kind: "table", table: "Baz" }, map), null);
});

test("the escape hatch reports the reason but is not itself a failure", () => {
  const sql = [
    "-- deploy-window-accepted: coordinated with the ops runbook, short window",
    'ALTER TABLE "Foo" DROP COLUMN "bar";',
  ].join("\n");
  const reason = findEscapeHatch(sql);
  assert.equal(reason, "coordinated with the ops runbook, short window");
});

test("no escape hatch line returns null", () => {
  const sql = 'ALTER TABLE "Foo" DROP COLUMN "bar";';
  assert.equal(findEscapeHatch(sql), null);
});

// The git-backed tests build their own two-commit repo instead of reading
// this repo's history: CI checks out one commit deep, so commit 91996e77
// is not there to replay. The fixture reproduces the #941 shape.
const SCRIPT = path.resolve("scripts/check-migration-drops.mjs");

const BASE_SCHEMA = [
  "model Deliverable {",
  "  id                 String @id",
  "  currentReviewRound Int    @default(0)",
  "}",
  "",
  "model DeliverableReview {",
  "  id String @id",
  "}",
  "",
].join("\n");

const DROP_SQL = [
  'ALTER TABLE "Deliverable" DROP COLUMN "currentReviewRound";',
  'DROP TABLE "DeliverableReview";',
  "",
].join("\n");

function makeFixtureRepo(): { dir: string; base: string; head: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "migration-drops-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  git("init", "-q");
  mkdirSync(path.join(dir, "prisma", "migrations", "20260101000000_init"), { recursive: true });
  writeFileSync(path.join(dir, "prisma", "schema.prisma"), BASE_SCHEMA);
  writeFileSync(path.join(dir, "prisma", "migrations", "20260101000000_init", "migration.sql"), "-- init\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD");
  mkdirSync(path.join(dir, "prisma", "migrations", "20260102000000_drop"), { recursive: true });
  writeFileSync(path.join(dir, "prisma", "migrations", "20260102000000_drop", "migration.sql"), DROP_SQL);
  git("add", "-A");
  git("commit", "-q", "-m", "drop");
  const head = git("rev-parse", "HEAD");
  return { dir, base, head };
}

function runScript(cwd: string, args: string[]): { status: number; output: string } {
  try {
    const output = execFileSync("node", [SCRIPT, ...args], { cwd, encoding: "utf8", stdio: "pipe" });
    return { status: 0, output };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? -1, output: String(e.stdout ?? "") + String(e.stderr ?? "") };
  }
}

test("git-backed: a #941-shaped drop names both real drops and exits 1", () => {
  const repo = makeFixtureRepo();
  try {
    const { status, output } = runScript(repo.dir, ["--base", repo.base, "--head", repo.head]);
    assert.equal(status, 1, output);
    assert.ok(output.includes("DeliverableReview"), output);
    assert.ok(output.includes("Deliverable.currentReviewRound"), output);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test("git-backed: base == head (post-drop) exits 0", () => {
  const repo = makeFixtureRepo();
  try {
    const { status, output } = runScript(repo.dir, ["--base", repo.head, "--head", repo.head]);
    assert.equal(status, 0, output);
    assert.ok(output.includes("no new migrations"), output);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test("git-backed: an unresolvable base exits 2, never 1, so it cannot pass for a found drop", () => {
  const repo = makeFixtureRepo();
  try {
    const { status, output } = runScript(repo.dir, ["--base", "does-not-exist", "--head", repo.head]);
    assert.equal(status, 2, output);
    assert.ok(output.includes("does not resolve"), output);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});
