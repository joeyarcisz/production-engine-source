import test from "node:test";
import assert from "node:assert/strict";
import { findProjectLocationConflicts } from "../../lib/project-location-conflicts";

const at = (iso: string) => new Date(iso);

test("finds overlapping UTC windows for the same location", () => {
  const conflicts = findProjectLocationConflicts([
    { id: "a", locationId: "loc", startsAt: at("2026-08-01T14:00:00Z"), endsAt: at("2026-08-01T18:00:00Z") },
    { id: "b", locationId: "loc", startsAt: at("2026-08-01T17:00:00Z"), endsAt: at("2026-08-01T19:00:00Z") },
  ]);
  assert.deepEqual(conflicts, [{ firstId: "a", secondId: "b", locationId: "loc" }]);
});

test("allows adjacent windows, separate locations, and incomplete ranges", () => {
  const conflicts = findProjectLocationConflicts([
    { id: "a", locationId: "one", startsAt: at("2026-08-01T14:00:00Z"), endsAt: at("2026-08-01T18:00:00Z") },
    { id: "b", locationId: "one", startsAt: at("2026-08-01T18:00:00Z"), endsAt: at("2026-08-01T20:00:00Z") },
    { id: "c", locationId: "two", startsAt: at("2026-08-01T15:00:00Z"), endsAt: at("2026-08-01T16:00:00Z") },
    { id: "d", locationId: "one", startsAt: null, endsAt: null },
  ]);
  assert.deepEqual(conflicts, []);
});
