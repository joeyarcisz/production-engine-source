/**
 * A closed project stopped appearing in lists and kept accepting new work.
 *
 * Closing a project writes `deletedAt`, which is list-hiding rather than
 * authorization: lib/wrap-access.ts explains why, and it is the right call:
 * wrap has to survive its own terminal action. The side effect is that the
 * project shell keeps serving a closed project, so every create form under it
 * stays reachable, and the create routes behind those forms had nothing
 * stopping them.
 *
 * The donor gates all four. PE inherited the pages and the guard and none of
 * the wiring, so a producer could add a call sheet, a talent call sheet, a
 * shoot day or a shot list to a job that had been closed and archived. The
 * schedule route was the closest to right and still wrong in its own way: a
 * local `deletedAt !== null` check answering 400 "Cannot add schedule days to
 * an archived project", a wall with no door in it.
 *
 * Both halves are pinned here, because either alone leaves the hole open. A
 * guarded route with an unguarded page shows a producer a form that will
 * reject them after they fill it in; a guarded page with an unguarded route is
 * a hidden button, not a lock.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

/**
 * The four places a producer starts new work on a project, each with the
 * action string that completes "Reopen the project to ...".
 *
 * The page and the route must carry the SAME action, so the refusal a
 * producer reads on screen and the one the API returns are one sentence.
 */
const CREATE_SURFACES = [
  {
    action: "add a call sheet",
    page: "app/app/production/projects/[id]/callsheets/new/page.tsx",
    route: "app/api/production/callsheets/route.ts",
  },
  {
    action: "add a talent call sheet",
    page: "app/app/production/projects/[id]/talent-callsheets/new/page.tsx",
    route: "app/api/production/talent-callsheets/route.ts",
  },
  {
    action: "add a shoot day",
    page: "app/app/production/projects/[id]/schedule/new/page.tsx",
    route: "app/api/production/schedule/route.ts",
  },
  {
    action: "add a shot list",
    page: "app/app/production/projects/[id]/shotlists/new/page.tsx",
    route: "app/api/production/shotlists/route.ts",
  },
] as const;

test("every create form refuses to draw itself on a closed project", () => {
  for (const { page, action } of CREATE_SURFACES) {
    const source = readFileSync(page, "utf8");
    assert.match(
      source,
      /import ClosedProjectNotice from "@\/components\/wrap\/ClosedProjectNotice"/,
      `${page} must import the notice`,
    );
    assert.match(
      source,
      /isWrapReadOnly\(project\)/,
      `${page} must ask whether the project is closed`,
    );
    assert.match(
      source,
      /<ClosedProjectNotice/,
      `${page} must render the notice, not merely import it`,
    );
    assert.match(
      source,
      new RegExp(`action="${action}"`),
      `${page} must name the action a producer came here to do`,
    );
    // getWrapProject, not getActiveProject: the latter treats deletedAt as
    // absence and would 404 the page instead of explaining it.
    assert.match(
      source,
      /getWrapProject\(/,
      `${page} must load through the wrap loader`,
    );
    assert.doesNotMatch(
      source,
      /getActiveProject\(/,
      `${page} must not 404 a project the producer just closed`,
    );
  }
});

test("every create route refuses the write behind it", () => {
  for (const { route, action } of CREATE_SURFACES) {
    const source = readFileSync(route, "utf8");
    assert.match(
      source,
      /import \{ refuseIfProjectClosed \} from "@\/lib\/wrap-access"/,
      `${route} must import the guard`,
    );
    assert.match(
      source,
      new RegExp(`refuseIfProjectClosed\\([\\s\\S]{0,120}?"${action}"`),
      `${route} must refuse with the same sentence its page shows`,
    );
  }
});

test("the schedule route no longer answers 400 with no way out", () => {
  // Comments stripped: the route's own comment quotes the predicate it
  // replaced, and prose about a fix is not the fix.
  const source = readFileSync("app/api/production/schedule/route.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(
    source,
    /Cannot add schedule days to an archived project/,
    "the old refusal named the wall and not the door; the guard names both",
  );
  assert.doesNotMatch(
    source,
    /project\.deletedAt !== null/,
    "one predicate for closed, and it lives in lib/wrap-access.ts",
  );
});

test("recording a payment stays exempt", () => {
  // The one deliberate hole, and it stays. Money that has already landed in
  // the bank has to be recordable against a finished job, or the state this
  // endpoint exists to fix, a wrapped project whose money page reads $0
  // collected, becomes uncorrectable without reopening.
  // tests/platform/external-payment.test.ts owns this rule; it is restated
  // here so a future sweep adding the guard everywhere has to read it twice.
  const source = readFileSync(
    "app/api/production/projects/[id]/external-payments/route.ts",
    "utf8",
  );
  assert.doesNotMatch(source, /refuseIfProjectClosed/);
});
