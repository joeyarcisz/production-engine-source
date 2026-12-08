import assert from "node:assert/strict";
import test from "node:test";

import { isCalendarMirrorable } from "../../lib/schedule-calendar-sync";

test("real live projects mirror to Google Calendar", () => {
  assert.equal(
    isCalendarMirrorable({ id: "cmtza0m6h0001jh04talbnpaa", isExample: false, deletedAt: null }),
    true,
  );
});

test("example fixtures never mirror, by column or by seeded id", () => {
  // The guided walkthrough carries isExample.
  assert.equal(
    isCalendarMirrorable({
      id: "pe-example-tenant-project-walkthrough",
      isExample: true,
      deletedAt: null,
    }),
    false,
  );
  // The calendar holds seed keeps isExample false on purpose; the id prefix
  // is what marks Ridgeline and Harbor & Pine as fixtures.
  assert.equal(
    isCalendarMirrorable({
      id: "pe-example-cmupduqgd00006lpc6ffeh8ps-project-ridgeline",
      isExample: false,
      deletedAt: null,
    }),
    false,
  );
});

test("soft-deleted projects never mirror", () => {
  assert.equal(
    isCalendarMirrorable({
      id: "cmtza0m6h0001jh04talbnpaa",
      isExample: false,
      deletedAt: new Date("2026-09-28T00:00:00Z"),
    }),
    false,
  );
});
