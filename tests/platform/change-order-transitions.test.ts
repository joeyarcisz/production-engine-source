import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canTransitionChangeOrder,
  changeOrderStatesThatCanTransitionTo,
} from "../../lib/change-orders";

/**
 * A change order carries money onto a project, so who decided it and from what
 * state is not a detail. Two guards have to agree: the readable check a route
 * runs before deciding, and the WHERE clause that makes the write atomic.
 */

test("the legal transitions are exactly the ones a change order can make", () => {
  assert.equal(canTransitionChangeOrder("draft", "submitted"), true);
  assert.equal(canTransitionChangeOrder("draft", "cancelled"), true);
  assert.equal(canTransitionChangeOrder("submitted", "approved"), true);
  assert.equal(canTransitionChangeOrder("submitted", "rejected"), true);

  assert.equal(
    canTransitionChangeOrder("draft", "approved"),
    false,
    "a change order cannot be approved before it is submitted",
  );
  assert.equal(
    canTransitionChangeOrder("approved", "rejected"),
    false,
    "an approved change order is decided; reversing it is a new change order",
  );
  assert.equal(canTransitionChangeOrder("cancelled", "submitted"), false);
});

test("the WHERE predicate is the inverse of the readable check", () => {
  const states = ["draft", "submitted", "approved", "rejected", "cancelled"] as const;
  for (const to of states) {
    const allowed = changeOrderStatesThatCanTransitionTo(to);
    for (const from of states) {
      assert.equal(
        allowed.includes(from),
        canTransitionChangeOrder(from, to),
        `the two guards disagree about ${from} -> ${to}, so a route's check and its write mean different things`,
      );
    }
  }
});

test("only a submitted order can be approved or rejected", () => {
  assert.deepEqual(changeOrderStatesThatCanTransitionTo("approved"), ["submitted"]);
  assert.deepEqual(changeOrderStatesThatCanTransitionTo("rejected"), ["submitted"]);
});

test("a terminal state is reachable from nothing it should not be", () => {
  assert.deepEqual(changeOrderStatesThatCanTransitionTo("submitted"), ["draft"]);
  assert.deepEqual(
    changeOrderStatesThatCanTransitionTo("cancelled").sort(),
    ["draft", "submitted"],
  );
});

test("every decision route guards the write, not just the read", () => {
  for (const action of ["submit", "approve", "reject"]) {
    const source = readFileSync(
      `app/api/change-orders/[id]/${action}/route.ts`,
      "utf8",
    );
    assert.match(
      source,
      /updateMany/,
      `${action} must flip the status with a guarded updateMany; a plain update overwrites a concurrent decision`,
    );
    assert.match(
      source,
      /count === 0/,
      `${action} must treat a zero-row flip as a conflict rather than reporting success`,
    );
  }
});
