/**
 * The talent POST route links each new talent call to a cast member and then
 * returns that cast member's email, phone and social handles. Without a
 * workspace check on castMemberId, an id from another workspace would read
 * those contact details out. The sibling PATCH route already checks it; this
 * pins the same check on the POST route, run for every entry before the first
 * create so a batch cannot slip one through.
 *
 * tenant-fk-injection.integration.test.ts proves on a real database that the
 * guard itself answers 404 for another workspace's id.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROUTE = path.join(
  process.cwd(),
  "app/api/production/talent-callsheets/[id]/talent/route.ts",
);

test("the talent POST route checks every castMemberId's workspace before any create", () => {
  const source = readFileSync(ROUTE, "utf8");

  const guard = source.indexOf("await assertRelationTenants(");
  assert.ok(guard !== -1, "expected an assertRelationTenants call");
  const guardCall = source.slice(guard, guard + 200);
  assert.match(guardCall, /entries\.map\(/, "the check must cover every entry");
  assert.match(guardCall, /prisma\.castMember/, "the check must be on castMember");

  const firstCreate = source.indexOf("prisma.talentCall.create(");
  assert.ok(firstCreate !== -1, "expected a talentCall create");
  assert.ok(guard < firstCreate, "the cast member check must run before the first create");

  assert.match(
    source,
    /if \(deniedCastMember\) return deniedCastMember;/,
    "a failed check must stop the request",
  );
});
