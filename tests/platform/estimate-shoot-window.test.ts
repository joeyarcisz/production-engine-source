/**
 * The shoot window a client reads must be the day the producer typed.
 *
 * Two defects are pinned here.
 *
 * The first was a false CLONE-NOTE. app/estimate/[token]/page.tsx omitted the
 * shoot window and documented the omission as "PE's Estimate model carries
 * neither column". Both columns existed and were populated by the scope-engine
 * handoff. A missing feature gets found; a false explanation stops the search,
 * so the ledger gate in scripts/check-clone-note-ledger.mjs now refuses a note
 * that denies a column the schema declares.
 *
 * The second is the trap that made the read path non-trivial. These are
 * DATE-ONLY columns: lib/admin-date-input.ts pins "YYYY-MM-DD" to midnight
 * UTC, so resolving them in a tenant's wall-clock zone prints the day BEFORE
 * the producer's for every tenant west of UTC. The window and the valid-until
 * date therefore render in UTC. That is the opposite of what an instant needs,
 * which is exactly why it is pinned rather than left to the next reader's
 * judgement.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  formatEstimateDateOnly,
  formatEstimateShootWindow,
  isEstimateDateOnlyExpired,
} from "../../lib/estimate-shoot-window";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

// The exact shape lib/admin-date-input.ts writes for an <input type="date">.
const dateOnly = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

test("a date-only column reads back as the calendar day that was typed", () => {
  assert.equal(formatEstimateDateOnly(dateOnly("2026-08-15")), "Aug 15, 2026");
  // The boundary case: midnight UTC is the previous evening in any zone west
  // of UTC. Rendering in the tenant zone here would return Aug 14.
  assert.equal(formatEstimateDateOnly(dateOnly("2026-01-01")), "Jan 1, 2026");
});

test("a two-sided window reads as a range", () => {
  assert.equal(
    formatEstimateShootWindow(dateOnly("2026-08-15"), dateOnly("2026-08-19")),
    "Shoot Aug 15, 2026 to Aug 19, 2026",
  );
});

test("a one-day shoot does not read as a range to itself", () => {
  assert.equal(
    formatEstimateShootWindow(dateOnly("2026-08-15"), dateOnly("2026-08-15")),
    "Shoot Date Aug 15, 2026",
  );
});

test("a half-open window still says what it knows", () => {
  assert.equal(formatEstimateShootWindow(dateOnly("2026-08-15"), null), "Shoot Date Aug 15, 2026");
  assert.equal(formatEstimateShootWindow(null, dateOnly("2026-08-19")), "Shoot By Aug 19, 2026");
});

test("no dates means no label, never an invented one", () => {
  assert.equal(formatEstimateShootWindow(null, null), null);
  assert.equal(formatEstimateShootWindow(undefined, undefined), null);
  assert.equal(formatEstimateShootWindow(new Date("not a date"), null), null);
});

test("the client-facing estimate page renders the window and no longer denies the columns", () => {
  const page = read("app/estimate/[token]/page.tsx");
  assert.match(page, /formatEstimateShootWindow/, "the token estimate page must render the window");
  assert.match(page, /view\.shootWindowStr/, "the window must reach the header meta strip");
  assert.doesNotMatch(
    page,
    /carries neither column/,
    "the false CLONE-NOTE must not come back",
  );
});

test("date-only columns on the client page do not go through the tenant zone", () => {
  const page = read("app/estimate/[token]/page.tsx");
  assert.match(
    page,
    /validUntilStr: formatDateOnly\(/,
    "validUntil is a date-only column; a tenant-zone render misdates it by a day",
  );
});

/**
 * The same date-only rule, applied to the deadline rather than the label.
 *
 * Expiry used to be `validUntil.getTime() < Date.now()`. Against a column
 * pinned to midnight UTC that closes the estimate at the START of the named
 * day in UTC, so a workspace in Central time refused a client's approval from
 * 7pm the evening BEFORE, under a portal heading still reading "Valid Until
 * August 15". A day is not an instant.
 */
test("an estimate is live through the whole of its valid-until day", () => {
  const chicago = "America/Chicago";
  // 11:59pm Central on the 15th: the day the producer typed is not over.
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: chicago,
      now: new Date("2026-08-16T04:59:00.000Z"),
    }),
    false,
  );
  // 12:01am Central on the 16th: it is.
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: chicago,
      now: new Date("2026-08-16T05:01:00.000Z"),
    }),
    true,
  );
});

test("the evening before the deadline is not expired, which is the defect", () => {
  // 7:00pm Central on the 14th. Midnight UTC on the 15th has passed as an
  // instant, so the old comparison returned true and the client was refused.
  const eveningBefore = new Date("2026-08-15T00:00:01.000Z");
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: "America/Chicago",
      now: eveningBefore,
    }),
    false,
  );
  assert.equal(
    dateOnly("2026-08-15").getTime() < eveningBefore.getTime(),
    true,
    "the instant comparison this replaces really did expire it here",
  );
});

test("a workspace east of UTC gets its own day, not London's", () => {
  // 9:00am Tokyo on the 16th: already the next day there, so it is over.
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: "Asia/Tokyo",
      now: new Date("2026-08-16T00:00:00.000Z"),
    }),
    true,
  );
  // 8:00am Tokyo on the 15th: still the 15th there.
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: "Asia/Tokyo",
      now: new Date("2026-08-14T23:00:00.000Z"),
    }),
    false,
  );
});

test("no deadline never expires, and a broken clock or date decides nothing", () => {
  assert.equal(isEstimateDateOnlyExpired(null), false);
  assert.equal(isEstimateDateOnlyExpired(undefined), false);
  assert.equal(isEstimateDateOnlyExpired(new Date("not a date")), false);
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2020-01-01"), { now: new Date("nope") }),
    false,
    "an unreadable clock must not expire a live estimate",
  );
});

test("an unusable tenant zone falls back rather than throwing on a client's page", () => {
  assert.equal(
    isEstimateDateOnlyExpired(dateOnly("2026-08-15"), {
      timeZone: "Not/AZone",
      now: new Date("2026-08-15T12:00:00.000Z"),
    }),
    false,
    "TenantConfig.ianaTimezone is free-form data; a typo must not 500 the portal",
  );
});

test("every expiry check compares days, not instants", () => {
  for (const rel of [
    "lib/estimate-portal.ts",
    "lib/estimate-response.ts",
    "lib/client-options.ts",
  ]) {
    const source = read(rel);
    assert.match(
      source,
      /isEstimateDateOnlyExpired/,
      `${rel} gates on validUntil and must use the day comparison`,
    );
    assert.doesNotMatch(
      source,
      /validUntil(?:\.getTime\(\)| ) *(?:<=?) *(?:now|Date\.now\(\))/,
      `${rel} still treats the date-only column as an instant`,
    );
    assert.doesNotMatch(
      source,
      /validUntil *> *now/,
      `${rel} still treats the date-only column as an instant`,
    );
  }
});

test("the public surfaces pass the workspace zone, which their scope does not carry", () => {
  for (const rel of [
    "app/estimate/[token]/page.tsx",
    "app/api/estimates/public/[token]/route.ts",
  ]) {
    assert.match(
      read(rel),
      /isEstimateExpired\([^)]*timeZone/,
      `${rel} re-enters scope with withTenant({ tenantId }), so it must supply the zone itself`,
    );
  }
});

test("the options page carries the window through to the client", () => {
  const page = read("app/estimate/options/[token]/page.tsx");
  assert.match(page, /formatEstimateShootWindow/);
  const options = read("lib/client-options.ts");
  assert.match(options, /shootStartDate: true/, "the canonical loader must select the columns");
  assert.match(options, /shootEndDate: true/);
});
