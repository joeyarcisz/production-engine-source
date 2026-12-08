import assert from "node:assert/strict";
import test from "node:test";
import { projectSetupNextAction, projectBriefStatus } from "../../lib/project-setup-next-action";

const empty = { id: "project-one", phase: "brief", description: null, deliverableNotes: null, notes: null, scheduleDays: [] };

test("empty early project points to its brief, including whitespace-only fields", () => {
  for (const phase of [null, "brief", "scope_bid", "awarded", "pre_pro"]) {
    const next = projectSetupNextAction({ ...empty, phase, description: " \n " });
    assert.equal(next?.label, "Add project brief");
    assert.equal(next?.href, "/app/production/projects/project-one/scope");
  }
});

test("any saved brief field or actual snapshot advances to the first shoot day", () => {
  for (const field of ["description", "deliverableNotes", "notes"]) {
    const next = projectSetupNextAction({ ...empty, [field]: "Saved brief text" });
    assert.equal(next?.href, "/app/production/projects/project-one/schedule/new", field);
  }
  assert.equal(projectSetupNextAction(empty, true)?.label, "Plan first shoot day");
});

test("existing day opens the schedule and later phases do not get setup prompts", () => {
  assert.equal(projectSetupNextAction({ ...empty, notes: "Saved", scheduleDays: [{ id: "day" }] })?.href,
    "/app/production/projects/project-one?tab=schedule");
  for (const phase of ["shoot", "post", "wrap", "closed", "unknown"]) {
    assert.equal(projectSetupNextAction({ ...empty, phase }), null, phase);
  }
});

test("manual text is saved, while only a real snapshot is locked", () => {
  assert.equal(projectBriefStatus(empty), null);
  assert.equal(projectBriefStatus({ ...empty, notes: "Internal context" }), "Brief saved");
  assert.equal(projectBriefStatus(empty, true), "Brief locked");
});

const prepared = { ...empty, description: "Product launch", scheduleDays: [{ id: "day-1" }] };
const shootDay = (key: string, dateKey: string, dayNumber: number, sheet: string | null = null, status: string | null = null) => ({
  key, dateKey, dayNumber, scheduleDayId: key, callSheetId: sheet,
  callSheetStatus: status, locationName: "North Studio",
});

test("home opens the next day's draft directly, keeping canonical day numbering and input order", () => {
  const days = [shootDay("day-3", "2026-09-18", 3), shootDay("day-1", "2026-09-08", 1), shootDay("day-2", "2026-09-15", 2, "sheet-2", "draft")];
  const before = structuredClone(days);
  const next = projectSetupNextAction(prepared, false, { shootDays: days, today: "2026-09-09" });
  assert.equal(next?.label, "Continue call sheet");
  assert.equal(next?.href, "/app/production/projects/project-one/callsheets/sheet-2");
  assert.match(next?.title ?? "", /Next shoot day.*Tue, Sep 15, 2026/);
  assert.equal(next?.detail, "Day 2 of 3 · North Studio");
  assert.match(next?.reason ?? "", /draft/);
  assert.deepEqual(next?.secondary, { label: "All shoot days", href: "/app/production/projects/project-one?tab=schedule" });
  assert.deepEqual(days, before);
});

test("today stays selected through the end of its workspace calendar day", () => {
  const days = [shootDay("today", "2026-09-09", 1), shootDay("tomorrow", "2026-09-10", 2)];
  const next = projectSetupNextAction(prepared, false, { shootDays: days, today: "2026-09-09" });
  assert.equal(next?.href, "/app/production/projects/project-one/schedule/today");
  assert.equal(next?.label, "Plan shoot day");
  assert.match(next?.title ?? "", /Today's shoot/);
});

test("same-date days use canonical numbering rather than input order", () => {
  const days = [shootDay("b", "2026-09-15", 2), shootDay("a", "2026-09-15", 1)];
  assert.equal(projectSetupNextAction(prepared, false, { shootDays: days, today: "2026-09-09" })?.href,
    "/app/production/projects/project-one/schedule/a");
});

test("past shoots use review language and choose the latest saved day", () => {
  const days = [shootDay("old", "2026-09-08", 1), shootDay("recent", "2026-09-09", 2, "past-sheet", "draft")];
  const next = projectSetupNextAction(prepared, false, { shootDays: days, today: "2026-09-10" });
  assert.equal(next?.label, "Review call sheet");
  assert.equal(next?.href, "/app/production/projects/project-one/callsheets/past-sheet");
  assert.match(next?.title ?? "", /Latest shoot day/);
  assert.match(next?.reason ?? "", /past/);
  assert.doesNotMatch(next?.reason ?? "", /upcoming|ready|complete|delivered/i);
  const noSheet = projectSetupNextAction(prepared, false, { shootDays: [shootDay("past-day", "2026-09-09", 1)], today: "2026-09-10" });
  assert.equal(noSheet?.label, "Review shoot day");
});

for (const status of ["sent", "confirmed", "unrecognized"]) {
  test(`saved ${status} status opens review without asserting delivery or readiness`, () => {
    const next = projectSetupNextAction(prepared, false, { shootDays: [shootDay("day", "2026-09-15", 1, "sheet", status)], today: "2026-09-09" });
    assert.equal(next?.label, "Review call sheet");
    assert.equal(next?.href, "/app/production/projects/project-one/callsheets/sheet");
    assert.doesNotMatch(next?.reason ?? "", /delivered|ready to shoot|everyone|approved|sent to/i);
    if (status !== "unrecognized") assert.match(next?.reason ?? "", new RegExp(`status: ${status}`, "i"));
  });
}

test("a canonical orphan sheet is useful work even when no ScheduleDay rows exist", () => {
  const day = { ...shootDay("orphan", "2026-09-15", 1, "orphan", "draft"), scheduleDayId: null, locationName: null };
  const next = projectSetupNextAction({ ...prepared, scheduleDays: [] }, false, { shootDays: [day], today: "2026-09-09" });
  assert.equal(next?.href, "/app/production/projects/project-one/callsheets/orphan");
  assert.equal(next?.detail, "Day 1 of 1");
});

test("missing or invalid canonical day context offers recovery without inventing a first day", () => {
  for (const shootDays of [null, [], [shootDay("bad", "2026-99-35", 1)]]) {
    const next = projectSetupNextAction(prepared, false, { shootDays, today: "2026-09-09" });
    assert.equal(next?.href, "/app/production/projects/project-one?tab=schedule");
    assert.match(next?.reason ?? "", /could not|unavailable/i);
    assert.doesNotMatch(next?.reason ?? "", /no shoot|first shoot|ready/i);
  }
});

test("canonical day context does not override an empty brief or later-phase boundary", () => {
  const context = { shootDays: [shootDay("day", "2026-09-15", 1, "sheet", "draft")], today: "2026-09-09" };
  assert.equal(projectSetupNextAction(empty, false, context)?.label, "Add project brief");
  for (const phase of ["shoot", "post", "wrap", "closed", "unknown"]) {
    assert.equal(projectSetupNextAction({ ...prepared, phase }, false, context), null);
  }
});
