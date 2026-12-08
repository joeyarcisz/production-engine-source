/**
 * "Sync from crew" on a call sheet's Key Contacts writes rows instead of 500ing.
 *
 * The editor posts `?seedFromCrew=1` with no body. The route parsed a JSON
 * body first, so every press logged "Unexpected end of JSON input" and the
 * producer saw "Failed to create key contact" (walked 2026-09-06; the donor
 * has the same dead button). The printed sheet already knew how to pick key
 * contacts from the crew; that scan now lives in lib/call-sheet-key-contacts
 * and the route writes its result as CallSheetKeyContact rows, skipping roles
 * the producer already has.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pickKeyContacts, unionCrewRows, type CallSheetCrewRow } from "../../lib/call-sheet-key-contacts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const row = (over: Partial<CallSheetCrewRow> & Pick<CallSheetCrewRow, "id" | "name" | "role">): CallSheetCrewRow => ({
  crewMemberId: null, callTime: null, phone: null, email: null, notes: null, ...over,
});

test("the route answers the sync before it looks for a JSON body", () => {
  const route = read("app/api/production/callsheets/[id]/key-contacts/route.ts");
  const seed = route.indexOf('searchParams.get("seedFromCrew") === "1"');
  const parse = route.indexOf("await req.json()");
  assert.ok(seed > 0 && parse > 0 && seed < parse, "the seed branch must come before req.json()");
  assert.match(route, /seedKeyContactsFromCrew\(id\)/);
  assert.match(route, /from "@\/lib\/call-sheet-key-contacts"/, "the route derives contacts the way the printed sheet does");
  assert.match(route, /!have\.has\(c\.role\.toLowerCase\(\)\)/, "roles the producer already wrote are skipped");
});

test("the printed sheet and the route share one derivation", () => {
  const print = read("lib/call-sheet-print.tsx");
  assert.match(print, /from "@\/lib\/call-sheet-key-contacts"/);
  assert.doesNotMatch(print, /const KEY_CONTACT_ROLES/, "the role table has one home");
  assert.match(print, /: pickKeyContacts\(crew, \{/);
});

test("the crew scan names the director, DP and producer, and falls back to the project's names", () => {
  const crew = unionCrewRows([
    [row({ id: "cc:1", crewMemberId: "m-dp", name: "Avery Brooks", role: "Director of Photography", callTime: "07:00" })],
    [row({ id: "pc:1", crewMemberId: "m-dp", name: "Avery Brooks", role: "Director of Photography", email: "avery@example.invalid" })],
    [row({ id: "pc:2", name: "Jordan Lee", role: "Gaffer" }), row({ id: "pc:3", name: "Sam Ortiz", role: "1st AD", phone: "555-0102" })],
  ]);
  assert.equal(crew.length, 3, "the same person across sources is one row");
  assert.equal(crew[0].email, "avery@example.invalid", "a later source fills the blank");
  const picked = pickKeyContacts(crew, { director: "Maya Chen", producer: null });
  assert.deepEqual(picked, [
    { role: "Director", name: "Maya Chen", phone: null, email: null },
    { role: "DP", name: "Avery Brooks", phone: null, email: "avery@example.invalid" },
    { role: "1st AD", name: "Sam Ortiz", phone: "555-0102", email: null },
  ]);
  assert.equal(pickKeyContacts([row({ id: "x", name: "Pat", role: "Art Director" })], { director: null, producer: null }).length, 0, "an art director is not the director");
});
