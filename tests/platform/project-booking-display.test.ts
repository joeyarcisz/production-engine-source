import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { CreatedBooking } from "../../app/app/production/projects/[id]/tabs/bookings/BookPersonForm";

const componentPath = "app/app/production/projects/[id]/tabs/bookings/ProjectBookingsList.tsx";
const sourceRoot = process.env.PE_BOOKING_DISPLAY_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const zones = ["UTC", "America/Chicago", "Pacific/Kiritimati"] as const;
type Zone = (typeof zones)[number];
type ListProps = {
  bookings: CreatedBooking[];
  projectId: string;
  onCancelled(bookingId: string): void;
  onDeleted(bookingId: string): void;
};
type ActionProps = {
  projectId: string;
  bookingId: string;
  onCancelled?: () => void;
  onDeleted?: () => void;
};
type Action = { kind: "cancel" | "delete"; props: ActionProps };

function booking(overrides: Partial<CreatedBooking> = {}): CreatedBooking {
  return {
    id: "booking-display", startDate: null, endDate: null, rate: null,
    currency: "USD", notes: null, cancelledAt: null, cancellationReason: null,
    createdAt: "2026-09-03T00:00:00Z", standingDayRateCentsAtLock: null,
    rateVarianceRationale: null,
    crewMember: { id: "crew-display", name: "Synthetic Crew", personId: null, person: null },
    castMember: null,
    ...overrides,
  };
}

/** Render the actual list and its private row through React's server renderer.
 * Only routing and the two existing action children are seams; they expose the
 * exact IDs/callbacks supplied by the real row without performing any writes.
 * Synchronous timezone controls restore the prior process setting every time. */
function renderBookings(bookings: CreatedBooking[], zone: Zone = "UTC") {
  const actions: Action[] = [];
  const callbacks: string[] = [];
  const file = path.join(sourceRoot, componentPath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  function actionChild(kind: Action["kind"]) {
    return function ActionControl(props: ActionProps) {
      actions.push({ kind, props });
      return createElement("button", {
        type: "button", "data-action": kind,
        "data-booking-id": props.bookingId, "data-project-id": props.projectId,
      }, kind === "cancel" ? "Cancel booking" : "Delete booking");
    };
  }
  const exports: { default?: ComponentType<ListProps> } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/app/app/people/[id]/sections/BookingCancellationInline") return { __esModule: true, default: actionChild("cancel") };
    if (id === "@/app/app/people/[id]/sections/BookingDeleteInline") return { __esModule: true, default: actionChild("delete") };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", outputText)(scopedRequire, exports);
  assert.ok(exports.default);
  const previousZone = process.env.TZ;
  let html: string;
  try {
    process.env.TZ = zone;
    assert.equal(new Intl.DateTimeFormat("en-US").resolvedOptions().timeZone, zone, "the requested display timezone must actually be active");
    html = renderToStaticMarkup(createElement(exports.default, {
      bookings, projectId: "booking-display-project",
      onCancelled: (id) => callbacks.push(`cancel:${id}`),
      onDeleted: (id) => callbacks.push(`delete:${id}`),
    }));
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const dates = text.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}\b/g) ?? [];
  return { html, text, dates, actions, callbacks };
}

test("locked rates, Standing at lock and signed variances retain their exact cents", () => {
  const above = renderBookings([booking({ rate: 120050, standingDayRateCentsAtLock: 120025 })]);
  assert.ok(above.text.includes("$1,200.50 day rate"), "the locked $1,200.50 must not round to $1,201");
  assert.ok(above.text.includes("Usual rate at lock: $1,200.25"));
  assert.ok(above.text.includes("+$0.25 variance"));
  const below = renderBookings([booking({ rate: 99975, standingDayRateCentsAtLock: 100050 })]);
  assert.ok(below.text.includes("$999.75 day rate"));
  assert.ok(below.text.includes("Usual rate at lock: $1,000.50"));
  assert.ok(below.text.includes("-$0.75 variance"));
  const equal = renderBookings([booking({ rate: 0, standingDayRateCentsAtLock: 0 })]);
  assert.match(equal.text, /\$0(?:\.00)? day rate/);
  assert.match(equal.text, /matches usual rate/);
  assert.doesNotMatch(equal.text, /rate not on file/);
});

test("a native one-day booking with a midnight-exclusive end displays the entered day in every timezone", () => {
  for (const zone of zones) {
    const rendered = renderBookings([booking({ startDate: "2026-10-15T00:00:00.000Z", endDate: "2026-10-16T00:00:00.000Z" })], zone);
    assert.deepEqual(rendered.dates, ["Oct 15, 2026"], `${zone}: the exclusive end is not a second booking day`);
  }
});

test("a native one-day booking with an inclusive last-millisecond end displays one entered day in every timezone", () => {
  for (const zone of zones) {
    const rendered = renderBookings([booking({ startDate: "2026-10-15T00:00:00.000Z", endDate: "2026-10-15T23:59:59.999Z" })], zone);
    assert.deepEqual(rendered.dates, ["Oct 15, 2026"], `${zone}: a one-day interval must not duplicate or shift its date`);
  }
});

test("native multiday bookings show both inclusive calendar dates for either end convention, including a DST change", () => {
  const windows = [
    { startDate: "2026-10-15T00:00:00.000Z", endDate: "2026-10-18T00:00:00.000Z", dates: ["Oct 15, 2026", "Oct 17, 2026"] },
    { startDate: "2026-10-15T00:00:00.000Z", endDate: "2026-10-17T23:59:59.999Z", dates: ["Oct 15, 2026", "Oct 17, 2026"] },
    { startDate: "2026-03-07T00:00:00.000Z", endDate: "2026-03-10T00:00:00.000Z", dates: ["Mar 7, 2026", "Mar 9, 2026"] },
  ];
  for (const zone of zones) {
    for (const window of windows) {
      const rendered = renderBookings([booking({ startDate: window.startDate, endDate: window.endDate })], zone);
      assert.deepEqual(rendered.dates, window.dates, `${zone}: ${window.startDate} through ${window.endDate}`);
    }
  }
});

test("timed bookings outside native day boundaries keep their existing local-date range behavior", () => {
  const windows: Array<{ startDate: string; endDate: string; dates: Record<Zone, string[]> }> = [
    {
      startDate: "2026-10-15T02:00:00.000Z", endDate: "2026-10-16T02:00:00.000Z",
      dates: { UTC: ["Oct 15, 2026", "Oct 16, 2026"], "America/Chicago": ["Oct 14, 2026", "Oct 15, 2026"], "Pacific/Kiritimati": ["Oct 15, 2026", "Oct 16, 2026"] },
    },
    {
      startDate: "2026-10-15T00:00:00.000Z", endDate: "2026-10-15T18:30:00.000Z",
      dates: { UTC: ["Oct 15, 2026", "Oct 15, 2026"], "America/Chicago": ["Oct 14, 2026", "Oct 15, 2026"], "Pacific/Kiritimati": ["Oct 15, 2026", "Oct 16, 2026"] },
    },
    {
      startDate: "2026-10-15T16:00:00.000Z", endDate: "2026-10-16T00:00:00.000Z",
      dates: { UTC: ["Oct 15, 2026", "Oct 16, 2026"], "America/Chicago": ["Oct 15, 2026", "Oct 15, 2026"], "Pacific/Kiritimati": ["Oct 16, 2026", "Oct 16, 2026"] },
    },
  ];
  for (const zone of zones) {
    for (const window of windows) {
      const rendered = renderBookings([booking({ startDate: window.startDate, endDate: window.endDate })], zone);
      assert.deepEqual(rendered.dates, window.dates[zone], `${zone}: timed window ${window.startDate} through ${window.endDate}`);
    }
  }
});

test("missing-data fallbacks, person links and active/cancelled action bindings remain intact", () => {
  assert.equal(renderBookings([]).html, "");
  const missing = renderBookings([booking({ crewMember: null })]);
  assert.match(missing.text, /Unknown person/);
  assert.match(missing.text, /dates not on file/);
  assert.match(missing.text, /rate not on file/);
  assert.doesNotMatch(missing.text, /Standing at lock|variance/);
  assert.match(renderBookings([booking({ startDate: "invalid", endDate: "invalid" })]).text, /\? - \?/);
  assert.deepEqual(renderBookings([booking({ startDate: "2026-10-15T13:00:00Z" })]).dates, ["Oct 15, 2026"]);
  const active = booking({
    id: "booking-active",
    crewMember: { id: "crew-active", name: "Projection name", personId: "person-active", person: { id: "person-active", displayName: "Synthetic Active" } },
  });
  const cancelled = booking({
    id: "booking-cancelled", cancelledAt: "2026-09-03T12:00:00Z", cancellationReason: "Schedule changed",
    crewMember: null,
    castMember: { id: "cast-cancelled", name: "Synthetic Talent", personId: null, person: null },
  });
  const controls = renderBookings([active, cancelled]);
  assert.match(controls.html, /href="\/app\/people\/person-active"/);
  assert.match(controls.text, /Synthetic Active/);
  assert.match(controls.text, /Talent.*Synthetic Talent/);
  assert.match(controls.text, /Active/);
  assert.match(controls.text, /Cancelled/);
  assert.match(controls.text, /Schedule changed/);
  assert.deepEqual(controls.actions.map(({ kind, props }) => [kind, props.bookingId, props.projectId]), [
    ["cancel", "booking-active", "booking-display-project"],
    ["delete", "booking-cancelled", "booking-display-project"],
  ]);
  assert.ok(controls.actions[0].props.onCancelled);
  assert.ok(controls.actions[1].props.onDeleted);
  controls.actions[0].props.onCancelled();
  controls.actions[1].props.onDeleted();
  assert.deepEqual(controls.callbacks, ["cancel:booking-active", "delete:booking-cancelled"]);
});
