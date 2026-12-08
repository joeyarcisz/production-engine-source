import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { formatAdminDateIso, setAdminTimeZoneResolver } from "../../lib/dates";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/**
 * A rights window that ends Dec 31 at 6:00 PM local printed as Jan 1.
 *
 * `.toISOString().slice(0, 10)` renders the UTC calendar day. For any tenant
 * west of Greenwich, a stamp late in the local day has already rolled over in
 * UTC, so the producer read a date one day later than the one the window
 * actually carries. On a rights window that is the difference between a
 * licence that is live and one that has lapsed.
 *
 * `formatAdminDateIso` formats in the tenant's own zone, resolved from
 * AsyncLocalStorage by lib/tenant-context.
 */

// ─────────────────────────────────────────────────────────────
// 1. The behaviour, proven against the two formatters
// ─────────────────────────────────────────────────────────────

test("a window ending 6pm local does not print as the next day", () => {
  // 2026-12-31 18:00 America/Chicago is 2027-01-01 00:00 UTC.
  const endsAt = new Date("2027-01-01T00:00:00.000Z");

  assert.equal(
    endsAt.toISOString().slice(0, 10),
    "2027-01-01",
    "the raw UTC rendering is the bug: it names a day the window does not reach",
  );

  const previous = setAdminTimeZoneResolverForTest("America/Chicago");
  try {
    assert.equal(
      formatAdminDateIso(endsAt),
      "2026-12-31",
      "the tenant-zone formatter must name the local day the window ends on",
    );
  } finally {
    previous();
  }
});

test("the tenant zone, not the server zone, decides the printed day", () => {
  const stamp = new Date("2027-01-01T00:00:00.000Z");

  const restoreChicago = setAdminTimeZoneResolverForTest("America/Chicago");
  const chicago = formatAdminDateIso(stamp);
  restoreChicago();

  const restoreLondon = setAdminTimeZoneResolverForTest("Europe/London");
  const london = formatAdminDateIso(stamp);
  restoreLondon();

  assert.equal(chicago, "2026-12-31");
  assert.equal(london, "2027-01-01");
  assert.notEqual(
    chicago,
    london,
    "two workspaces on the same instant must be able to read different local days",
  );
});

test("a null or absent date formats to empty rather than throwing", () => {
  assert.equal(formatAdminDateIso(null), "");
  assert.equal(formatAdminDateIso(undefined), "");
});

/** Swap the resolver and hand back a restore function. */
function setAdminTimeZoneResolverForTest(timeZone: string): () => void {
  setAdminTimeZoneResolver(() => timeZone);
  return () => setAdminTimeZoneResolver(() => "UTC");
}

// ─────────────────────────────────────────────────────────────
// 2. The rights surfaces route through it
// ─────────────────────────────────────────────────────────────

const RIGHTS_SURFACES: Array<[file: string, why: string]> = [
  [
    "app/app/production/projects/[id]/traffic/rights/page.tsx",
    "a project's rights windows and their expiration events",
  ],
  ["app/app/traffic/rights/page.tsx", "the cross-project rights dashboard"],
];

test("no rights surface renders a raw UTC calendar day", () => {
  for (const [file, why] of RIGHTS_SURFACES) {
    const source = read(file);
    assert.doesNotMatch(
      source,
      /\.toISOString\(\)\s*\.?\s*slice\(0,\s*10\)/,
      `${file} (${why}) prints a UTC day, so a window ending 6pm local reads as the next day`,
    );
    assert.match(
      source,
      /formatAdminDateIso/,
      `${file} (${why}) must format in the tenant's zone`,
    );
  }
});

/**
 * The read-side fix is only half of it. The quick-add form seeded its start
 * and end dates from `new Date().toISOString().slice(0, 10)`, so a producer
 * opening it after ~6pm local pre-filled TOMORROW and stored it. Fixing only
 * the display would have left the data itself a day out.
 */
test("the rights quick-add form seeds its dates from the local day", () => {
  const source = read("app/app/production/projects/[id]/tabs/BudgetTab.tsx");

  assert.doesNotMatch(
    source,
    /const \[rightsStart, setRightsStart\] = useState\(\(\) => new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\)/,
    "the rights start date must not default to the UTC day",
  );
  assert.match(
    source,
    /todayIsoInBrowserZone/,
    "BudgetTab must seed its rights dates from the local day",
  );
  // Not formatAdminDateIso: BudgetTab is a client component, and the tenant
  // zone resolver only exists on the server. Calling it here would still
  // return UTC, which is the bug wearing the fix's name.
  assert.match(source, /"use client"/);
});

test("the local-day helper does not roll over after 6pm", async () => {
  const { todayIsoInBrowserZone } = await import("../../lib/dates");

  // A Date built from local parts is the same local day whatever the zone, so
  // this assertion holds on any machine that runs it. The UTC rendering of the
  // same instant is what can differ, and that is exactly the defect.
  const evening = new Date(2026, 11, 31, 18, 0, 0);
  assert.equal(todayIsoInBrowserZone(evening), "2026-12-31");

  const earlyMorning = new Date(2027, 0, 1, 1, 0, 0);
  assert.equal(todayIsoInBrowserZone(earlyMorning), "2027-01-01");

  // Single-digit months and days are zero padded, so the value is a legal
  // <input type="date"> value rather than "2026-1-5".
  assert.equal(todayIsoInBrowserZone(new Date(2026, 0, 5, 12)), "2026-01-05");
});
