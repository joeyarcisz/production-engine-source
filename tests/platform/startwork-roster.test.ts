import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  STARTWORK_STEPS,
  bookedCrewMemberIds,
  isStartworkComplete,
} from "@/lib/pre-pro/startwork-steps";

/**
 * Startwork paperwork.
 *
 * The defect: the pre-pro cockpit has always shown a "Startwork incomplete"
 * tile counting booked crew whose packet is missing any of four steps. There
 * was NO startwork screen anywhere, and three of the four steps had no writer
 * a producer could reach. `lib/w9-requests.ts` flips `w9Received` when a W-9
 * comes back; `directDepositOnFile`, `i9Verified` and `dealMemoOnFile` were
 * settable only through PATCH /api/pre-pro/startwork/[id], which nothing in
 * the product called. The tile counted a number that could never reach zero.
 */

const ALL_DONE = {
  w9Received: true,
  directDepositOnFile: true,
  i9Verified: true,
  dealMemoOnFile: true,
};

test("completion needs every step, not most of them", () => {
  assert.equal(isStartworkComplete(ALL_DONE), true);
  for (const { key } of STARTWORK_STEPS) {
    assert.equal(
      isStartworkComplete({ ...ALL_DONE, [key]: false }),
      false,
      `${key} alone should hold the packet open`,
    );
  }
});

test("a booking is read through both id shapes", () => {
  // A booking points at its crew member two ways, and different paths in this
  // product write different shapes (the same split crew-conflicts handles).
  // Reading only resourceId drops crew off the roster, and the person dropped
  // is the one nobody chases for a W-9.
  const ids = bookedCrewMemberIds([
    { crewMemberId: "crew_typed", resourceType: "PERSON", resourceId: null },
    { crewMemberId: null, resourceType: "PERSON", resourceId: "crew_poly" },
  ]);
  assert.deepEqual(ids.sort(), ["crew_poly", "crew_typed"]);
});

test("the typed FK wins when a booking carries both", () => {
  const ids = bookedCrewMemberIds([
    { crewMemberId: "crew_1", resourceType: "PERSON", resourceId: "person_1" },
  ]);
  assert.deepEqual(ids, ["crew_1"]);
});

test("non-person bookings are not on the roster", () => {
  // A camera package does not owe a W-9.
  const ids = bookedCrewMemberIds([
    { crewMemberId: null, resourceType: "RENTAL_ITEM", resourceId: "item_1" },
    { crewMemberId: null, resourceType: "LOCATION", resourceId: "loc_1" },
  ]);
  assert.deepEqual(ids, []);
});

test("one crew member booked twice appears once", () => {
  const ids = bookedCrewMemberIds([
    { crewMemberId: "crew_1", resourceType: "PERSON", resourceId: null },
    { crewMemberId: "crew_1", resourceType: "PERSON", resourceId: null },
  ]);
  assert.deepEqual(ids, ["crew_1"]);
});

test("the startwork page exists and is linked from pre-pro", () => {
  assert.ok(
    existsSync("app/app/production/projects/[id]/pre-pro/startwork/page.tsx"),
    "the tile counted against a page that did not exist",
  );
  const index = readFileSync(
    "app/app/production/projects/[id]/pre-pro/page.tsx",
    "utf8",
  );
  assert.match(index, /pre-pro\/startwork/);
});

test("the tile and the page read one roster", () => {
  // The tile used to run its own booking query against resourceId only. Two
  // definitions of "booked crew" is how a count and the list under it end up
  // disagreeing.
  const cockpit = readFileSync("components/admin/PrePoCockpitCards.tsx", "utf8");
  assert.match(cockpit, /loadStartworkRoster/);
  assert.match(cockpit, /isStartworkComplete/);
  assert.doesNotMatch(cockpit, /startworkPacket\.count/);
});

test("the client row never imports the prisma-bearing roster module", () => {
  // This broke the production build once: StartworkRosterRow is a client
  // component, and lib/pre-pro/startwork-roster imports prisma at top level,
  // so pulling the step list from there dragged the server database stack
  // into the browser bundle and Turbopack refused to emit the page. The pure
  // half lives in startwork-steps for exactly this reason.
  const row = readFileSync("components/admin/StartworkRosterRow.tsx", "utf8");
  assert.match(row, /"use client"/);
  assert.match(row, /@\/lib\/pre-pro\/startwork-steps/);
  assert.doesNotMatch(row, /@\/lib\/pre-pro\/startwork-roster/);
  assert.doesNotMatch(
    readFileSync("lib/pre-pro/startwork-steps.ts", "utf8"),
    /from "@\/lib\/prisma"/,
  );
});

test("every step is reachable from the row control", () => {
  // The point of the change: all four render as something a producer can tick.
  const row = readFileSync("components/admin/StartworkRosterRow.tsx", "utf8");
  assert.match(row, /STARTWORK_STEPS\.map/);
  assert.match(row, /type="checkbox"/);
  assert.match(row, /method: "PATCH"/);
});

test("a first tick opens the packet rather than demanding one", () => {
  // Crew with no packet yet are on the roster with every step false. Making a
  // producer press "open a packet" first would be a step that exists only
  // because of how the rows are stored.
  const row = readFileSync("components/admin/StartworkRosterRow.tsx", "utf8");
  assert.match(row, /if \(!id\)/);
  assert.match(row, /"\/api\/pre-pro\/startwork"/);
});
