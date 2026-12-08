import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { rollUpDeliverableStatus } from "../../lib/deliverable-rollup";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const code = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/**
 * `Deliverable.status` was hand-set only. Every traffic write path moved the
 * VERSION forward (wip to review to finish safe to release safe to delivered)
 * and left the parent deliverable exactly where a human last typed it, so a
 * deliverable with a packaged, delivered cut under it still read NOT_STARTED
 * on the Deliverables tab.
 *
 * The second symptom is quieter and worse: the tab's overdue check reads
 * `status === "DELIVERED" || status === "APPROVED"` to decide whether a due
 * date still matters. A stale NOT_STARTED means an already-delivered cut keeps
 * showing up as overdue.
 */

// ─────────────────────────────────────────────────────────────
// 1. The rule itself
// ─────────────────────────────────────────────────────────────

test("every version delivered rolls the deliverable up to DELIVERED", () => {
  assert.equal(rollUpDeliverableStatus(["delivered"]), "DELIVERED");
  assert.equal(
    rollUpDeliverableStatus(["delivered", "delivered"]),
    "DELIVERED",
  );
});

test("a delivery does not roll up while a sibling cut is still open", () => {
  // This is the case that makes "every" the right quantifier. One cut out the
  // door does not mean the deliverable is out the door.
  assert.equal(rollUpDeliverableStatus(["delivered", "wip"]), "IN_REVIEW");
  assert.equal(
    rollUpDeliverableStatus(["delivered", "review"]),
    "IN_REVIEW",
  );
});

test("release-safe and delivered cuts together read APPROVED", () => {
  assert.equal(rollUpDeliverableStatus(["releasesafe"]), "APPROVED");
  assert.equal(
    rollUpDeliverableStatus(["releasesafe", "delivered"]),
    "APPROVED",
  );
});

test("any version past wip puts the deliverable in review", () => {
  assert.equal(rollUpDeliverableStatus(["wip", "review"]), "IN_REVIEW");
  assert.equal(rollUpDeliverableStatus(["wip", "finishsafe"]), "IN_REVIEW");
  assert.equal(rollUpDeliverableStatus(["finishsafe"]), "IN_REVIEW");
});

test("versions that are all still wip read IN_EDIT", () => {
  assert.equal(rollUpDeliverableStatus(["wip"]), "IN_EDIT");
  assert.equal(rollUpDeliverableStatus(["wip", "wip"]), "IN_EDIT");
});

test("a deliverable with no versions keeps the status a human set", () => {
  // Returning null rather than a status is what stops the rollup overwriting a
  // deliberate NOT_STARTED or IN_PRODUCTION on a deliverable nobody has cut a
  // version for yet.
  assert.equal(rollUpDeliverableStatus([]), null);
});

test("the rollup never invents a status outside the ladder it derives", () => {
  // NOT_STARTED, IN_PRODUCTION and REVISION are human judgements about work
  // that has not reached the version ladder, or has come back from a client.
  // No arrangement of version statuses should produce them.
  const statuses = ["wip", "review", "finishsafe", "releasesafe", "delivered"] as const;
  const produced = new Set<string>();
  for (const a of statuses) {
    for (const b of statuses) {
      for (const c of statuses) {
        const result = rollUpDeliverableStatus([a, b, c]);
        if (result) produced.add(result);
      }
    }
  }
  assert.deepEqual(
    [...produced].sort(),
    ["APPROVED", "DELIVERED", "IN_EDIT", "IN_REVIEW"],
  );
});

// ─────────────────────────────────────────────────────────────
// 2. Every write path that moves a version calls it
// ─────────────────────────────────────────────────────────────

const VERSION_WRITE_PATHS: Array<[file: string, what: string]> = [
  ["app/api/traffic/versions/route.ts", "cutting the first version"],
  [
    "app/api/traffic/versions/[id]/advance/route.ts",
    "advancing a version up the ladder",
  ],
  ["app/api/traffic/receipts/route.ts", "logging a delivery receipt"],
];

test("every traffic write that moves a version rolls the deliverable up", () => {
  for (const [file, what] of VERSION_WRITE_PATHS) {
    assert.match(
      code(file),
      /syncDeliverableStatus\(/,
      `${file} (${what}) must roll the parent deliverable up, or the Deliverables tab keeps showing a status the work has moved past`,
    );
  }
});

test("the receipt route rolls up the version's own deliverable", () => {
  const source = code("app/api/traffic/receipts/route.ts");

  // The receipt takes the version straight to delivered without going through
  // the advance route, so this is the only place that rollup can happen.
  assert.match(
    source,
    /syncDeliverableStatus\(\s*pkg\.versionVariant\.deliverableId/,
    "receipts must roll up the deliverable the packaged version belongs to",
  );
  // The rollup sits outside the $transaction. A derived convenience must never
  // be able to roll back a receipt the producer successfully logged.
  const txEnd = source.indexOf("return NextResponse.json(receipt");
  const rollupAt = source.indexOf("syncDeliverableStatus(");
  assert.ok(
    rollupAt !== -1 && rollupAt < txEnd,
    "the rollup must run after the transaction commits and before the response",
  );
  assert.doesNotMatch(
    source,
    /tx\.\w+[\s\S]{0,400}syncDeliverableStatus\([\s\S]{0,80}\}\s*\)\s*;\s*return row/,
    "the rollup must not run inside the transaction callback",
  );
});

test("the version detail PATCH cannot reassign the version to another deliverable", () => {
  const source = code("app/api/traffic/versions/[id]/route.ts");
  assert.doesNotMatch(source, /deliverableId: z\.string/);
  assert.doesNotMatch(source, /projectId: z\.string/);
});

test("a failed rollup does not fail the caller's write", () => {
  const source = read("lib/deliverable-rollup.ts");
  // The rollup is a derived convenience. A producer who just logged a delivery
  // receipt must not see that write fail because a follow-up read did.
  assert.match(source, /catch/);
  assert.match(source, /logError/);
});

test("the rollup reads and writes inside the tenant filter", () => {
  const source = code("lib/deliverable-rollup.ts");
  assert.match(source, /prisma\.versionVariant\.findMany/);
  assert.match(
    source,
    /prisma\.deliverable\.findFirst/,
    "a bare-id lookup must stay inside the tenant filter, so findFirst rather than findUnique",
  );
  assert.doesNotMatch(source, /findUnique/);
});
