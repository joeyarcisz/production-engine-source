import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatAdminDateIso } from "@/lib/dates";
import { withTenant } from "@/lib/tenant-context";

/**
 * The closeouts page printed its dates in UTC.
 *
 * `formatDate` was `d.toISOString().slice(0, 10)`, so a payroll marked issued
 * at 11:01 PM in a Chicago workspace on 2026-09-26 read "2026-09-27" under
 * Payroll issued, while billing readiness on the same job said 9/26/2026.
 * Vendor "Closed at" and payroll "Timecards finalized" and "Closed at" went
 * through the same function.
 *
 * The page runs inside runPageInTenantScope, which reads
 * TenantConfig.ianaTimezone and stamps it into the tenant scope. The fix is to
 * format with formatAdminDateIso, which reads that zone.
 */

const PAGE = readFileSync(
  "app/app/production/projects/[id]/wrap/closeouts/page.tsx",
  "utf8",
);

// 2026-09-26 23:01 America/Chicago (CDT, UTC-5) is 2026-09-27 04:01 UTC.
const ISSUED_LATE_EVENING = new Date("2026-09-27T04:01:00.000Z");

test("a late-evening Chicago timestamp prints as that local day", async () => {
  assert.equal(
    ISSUED_LATE_EVENING.toISOString().slice(0, 10),
    "2026-09-27",
    "the old UTC rendering names the next day, which is the bug",
  );

  const printed = await withTenant(
    { tenantId: "wrap-closeouts-tz", timezone: "America/Chicago" },
    () => formatAdminDateIso(ISSUED_LATE_EVENING),
  );
  assert.equal(printed, "2026-09-26");
});

test("the workspace zone decides the day, not the server", async () => {
  const utcWorkspace = await withTenant(
    { tenantId: "wrap-closeouts-tz", timezone: "UTC" },
    () => formatAdminDateIso(ISSUED_LATE_EVENING),
  );
  assert.equal(utcWorkspace, "2026-09-27");
});

test("the closeouts page formats every date in the workspace zone", () => {
  assert.doesNotMatch(
    PAGE,
    /\.toISOString\(\)\s*\.slice\(0,\s*10\)/,
    "a raw UTC calendar day is back on the closeouts page",
  );
  assert.match(PAGE, /return formatAdminDateIso\(d\);/);
  // The zone only reaches formatAdminDateIso through the page's tenant scope.
  assert.match(PAGE, /runPageInTenantScope\(\(\) =>\s*ProjectWrapCloseoutsPage\(/);

  // All four dates on the page go through formatDate.
  for (const field of [
    "closeout.closedAt",
    "payrollCloseout.timecardsFinalizedAt",
    "payrollCloseout.payrollIssuedAt",
    "payrollCloseout.closedAt",
  ]) {
    assert.ok(PAGE.includes(`formatDate(${field})`), `${field} is not formatted by formatDate`);
  }
});
