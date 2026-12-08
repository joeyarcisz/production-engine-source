import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatAdminDateTimeWithZone } from "@/lib/dates";
import { withTenant } from "@/lib/tenant-context";

/**
 * The signed document page named the wrong zone on its audit line.
 *
 * app/d/[token] printed "Electronically signed by X on <time> UTC." with the
 * time from formatAdminDateTime, which reads in the workspace's own zone. A
 * signature stored at 2026-09-29 03:49:54 UTC in a Chicago workspace read
 * "September 28, 2026 at 10:49 PM UTC" on production. The hour was Central,
 * the label was UTC, and the line is a signed record.
 *
 * The stamp now takes its zone label from the same formatter that picked the
 * hour, so the two cannot disagree.
 */

const SIGNED_AT = new Date("2026-09-29T03:49:54Z");

test("a Chicago workspace stamp names Central time, not UTC", async () => {
  const printed = await withTenant(
    { tenantId: "sig-tz", timezone: "America/Chicago" },
    () => formatAdminDateTimeWithZone(SIGNED_AT),
  );
  assert.equal(printed, "September 28, 2026 at 10:49 PM CDT");
});

test("a UTC workspace stamp says UTC and shows the UTC hour", async () => {
  const printed = await withTenant(
    { tenantId: "sig-tz-utc", timezone: "UTC" },
    () => formatAdminDateTimeWithZone(SIGNED_AT),
  );
  assert.equal(printed, "September 29, 2026 at 3:49 AM UTC");
});

test("an explicit zone wins and is the zone named", () => {
  assert.equal(
    formatAdminDateTimeWithZone(SIGNED_AT, "America/Los_Angeles"),
    "September 28, 2026 at 8:49 PM PDT",
  );
});

test("the signed document page appends no hand-written zone label", () => {
  const page = readFileSync("app/d/[token]/page.tsx", "utf8");
  assert.match(page, /formatAdminDateTimeWithZone/);
  assert.doesNotMatch(page, /\} UTC\./);
});
