import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  mapOverageActors,
  overageActorIds,
  type OverageActor,
} from "../../lib/overage-request-people";

/**
 * An overage request is a budget-overrun approval ladder. Who raised it, who
 * moved it a step and who signed it off is the accountability record.
 *
 * The routes write all three ids. The list route then returned
 * `openedByUser: null, resolvedByUser: null` and a null on every transition,
 * hardcoded. The Budget tab is the only place OverageRequestCard renders and
 * it reads the list, so "Opened by", "Resolved by" and the name beside each
 * ladder step were unreachable everywhere in the product, while the correct
 * lookup sat in a detail route with no UI on it.
 */

const LIST = "app/api/finance/overage-requests/route.ts";
const DETAIL = "app/api/finance/overage-requests/[id]/route.ts";
const CARD = "components/admin/OverageRequestCard.tsx";
const read = (path: string) =>
  readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

type Row = {
  id: string;
  openedByUserId: string | null;
  resolvedByUserId: string | null;
  transitions: Array<{ id: string; transitionedByUserId: string | null }>;
};

const row = (over: Partial<Row> = {}): Row => ({
  id: "ov_1",
  openedByUserId: "u_open",
  resolvedByUserId: "u_close",
  transitions: [{ id: "t_1", transitionedByUserId: "u_open" }],
  ...over,
});

const directory = new Map<string, OverageActor>([
  ["u_open", { id: "u_open", name: "Dana" }],
  ["u_close", { id: "u_close", name: "Ray" }],
]);

test("every actor on a page is collected once", () => {
  const ids = overageActorIds([
    row(),
    row({ openedByUserId: "u_open", resolvedByUserId: null, transitions: [{ id: "t_2", transitionedByUserId: "u_third" }] }),
  ]);
  assert.deepEqual([...ids].sort(), ["u_close", "u_open", "u_third"]);
  // One lookup for the page, not one per row, and never for an empty page.
  assert.deepEqual(overageActorIds([row({ openedByUserId: null, resolvedByUserId: null, transitions: [] })]), []);
});

test("the names land on the fields the card reads", () => {
  const [shaped] = mapOverageActors([row()], directory);
  assert.deepEqual(shaped.openedByUser, { id: "u_open", name: "Dana" });
  assert.deepEqual(shaped.resolvedByUser, { id: "u_close", name: "Ray" });
  assert.deepEqual(shaped.transitions[0].transitionedByUser, { id: "u_open", name: "Dana" });
  // The rest of the row survives.
  assert.equal(shaped.id, "ov_1");
  assert.equal(shaped.transitions[0].id, "t_1");
});

test("an unresolved request has no resolver, and that is not an error", () => {
  const [shaped] = mapOverageActors([row({ resolvedByUserId: null })], directory);
  assert.equal(shaped.resolvedByUser, null);
  assert.deepEqual(shaped.openedByUser, { id: "u_open", name: "Dana" });
});

test("a deleted account reads as no one, never as a raw id", () => {
  // The columns are bare ids with no foreign key, so a removed account leaves
  // the id behind. The card hides the line on null; printing the cuid at a
  // producer would be worse than saying nothing.
  const [shaped] = mapOverageActors([row({ openedByUserId: "u_gone" })], directory);
  assert.equal(shaped.openedByUser, null);
});

test("the list route attaches actors instead of hardcoding null", () => {
  const list = read(LIST);
  assert.match(list, /attachOverageActors\(rows\)/);
  assert.doesNotMatch(list, /openedByUser: null/);
  assert.doesNotMatch(list, /resolvedByUser: null/);
  assert.doesNotMatch(list, /transitionedByUser: null/);
});

test("both routes answer from the same helper", () => {
  for (const route of [LIST, DETAIL]) {
    assert.match(read(route), /from "@\/lib\/overage-request-people"/, route);
  }
  // The detail route's own copy of the lookup is gone, so the card cannot show
  // a name on one surface and a blank on the other.
  assert.doesNotMatch(read(DETAIL), /prisma\.authUser\.findMany/);
});

test("the card still renders what the routes now send", () => {
  const card = read(CARD);
  assert.match(card, /overage\.openedByUser &&/);
  assert.match(card, /overage\.openedByUser\.name/);
  assert.match(card, /transitionedByUser\?\.name/);
});
