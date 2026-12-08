/**
 * A follow-up the producer believes is snoozed goes on being due today.
 *
 * The three row actions on this section never bound their response. They
 * awaited the request, ignored whatever came back, and called
 * router.refresh() either way. The refresh redraws the identical row, so a
 * refused complete, snooze or delete looked exactly like the button not
 * having registered the click.
 *
 * Snooze is the one that costs something later. Complete and delete leave a
 * row visibly still there, which at least prompts a second try. A snooze that
 * was refused leaves a follow-up the producer has decided not to think about
 * for a week, still due, still nagging, or worse, quietly ignored because
 * they believe it moved.
 *
 * onCreate directly above these was already honest, through ApiMessageError
 * and this file's error slot. That slot lives inside the add form, which is
 * usually closed when a row action runs, so the rows needed their own.
 *
 * Not in this change: components/admin/OpportunityQuickPanel.tsx, which the
 * same sweep flagged for three handlers. All three report through
 * setToastMessage and one of them also reverts an optimistic pill. The sweep
 * regex did not know the name. Read the file before believing the ranking.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/app/people/[id]/sections/FollowUpSection.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|function )\s)/)
    .map((body) => ({
      name: /(?:async function|function)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a follow-up row action that is refused says so", () => {
  test("no row action calls the API without going through the guard", () => {
    // Every row action must route through runRowAction, which is the only
    // place in this file that decides whether to refresh.
    for (const name of ["onComplete", "onSnooze", "onDelete"]) {
      const h = handlers().find((x) => x.name === name);
      assert.ok(h, `${name} must still exist`);
      assert.match(h.body, /runRowAction\(/, `${name} must go through runRowAction`);
      // The fetch is a thunk PASSED to runRowAction, never awaited here, so
      // the handler cannot reach the response without the guard seeing it.
      assert.doesNotMatch(
        h.body,
        /await fetch\(/,
        `${name} must not await its own fetch, or it can skip the guard`,
      );
      // And the verb stays a literal at the call site. check:fetch-methods
      // reads it there; a RequestInit passed by name reads as a GET.
      assert.match(h.body, /method: "(?:PATCH|DELETE)"/, `${name} must name its verb inline`);
    }
  });

  test("the refresh only runs when the request succeeded", () => {
    const run = handlers().find((h) => h.name === "runRowAction");
    assert.ok(run, "runRowAction must still exist");
    // The defect verbatim: `await fetch(...); router.refresh();`. A refresh
    // that runs regardless redraws the unchanged row as if it had changed.
    const guard = run.body.indexOf("if (!res.ok)");
    const refresh = run.body.indexOf("router.refresh()");
    assert.ok(guard !== -1, "runRowAction must check res.ok");
    assert.ok(refresh > guard, "router.refresh() must sit after the guard");
    assert.match(run.body, /return false;/);
  });

  test("a refused snooze says the follow-up is still due", () => {
    const snooze = handlers().find((h) => h.name === "onSnooze");
    assert.ok(snooze, "onSnooze must still exist");
    // "Something went wrong" is no use. The producer's next action depends on
    // knowing the date did not move.
    assert.match(snooze.body, /still due/);
  });

  test("the message reaches a slot outside the add form", () => {
    // The pre-existing `error` slot sits inside `{open ? <form>…}`. A row
    // action can run with that form closed, so its message needs its own
    // place or it is written somewhere nobody is looking.
    assert.match(source, /\{rowError \? \(/);
    assert.match(source, /role="alert"/);
    assert.ok(
      source.indexOf("{rowError ? (") < source.indexOf("{active.length > 0 ?"),
      "the row failure belongs above the list it refers to",
    );
  });
});
