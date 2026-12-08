import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import test from "node:test";
import { formatAdminDate } from "../../lib/dates";
import { withTenant } from "../../lib/tenant-context";

/**
 * A public token page has no session, so nothing stamps a timezone on the
 * render scope and the shared formatters fall back to UTC. Every date such a
 * page shows a person is therefore wrong by up to a day for every workspace
 * west of Greenwich, which is every workspace this product has.
 *
 * Two pages had the gap: /w9/[token] told a crew member their upload link
 * expired on a day that was not the producer's, and /budget/[token] stamped
 * "Cost stack as of" in the serverless region's zone.
 */

test("a tenant scope's timezone reaches the shared date formatter", async () => {
  // 02:00 UTC on the 5th is still the 4th in Chicago. This is the mechanism
  // /budget/[token] relies on by running its whole render inside the scope.
  const instant = new Date("2026-10-05T02:00:00.000Z");
  const chicago = await withTenant(
    { tenantId: "tz-test", timezone: "America/Chicago" },
    async () => formatAdminDate(instant, { year: "numeric", month: "long", day: "numeric" }),
  );
  const utc = await withTenant({ tenantId: "tz-test" }, async () =>
    formatAdminDate(instant, { year: "numeric", month: "long", day: "numeric" }),
  );
  assert.equal(chicago, "October 4, 2026");
  assert.equal(utc, "October 5, 2026", "no timezone in scope still means UTC");
});

test("every public token page that shows a date resolves a zone for it", () => {
  // A date call with neither an explicit timeZone option nor a resolved
  // workspace zone renders in whatever zone the serverless region runs in.
  const DATE_CALL =
    /toLocaleDateString\(|toLocaleTimeString\(|toLocaleString\(|new Intl\.DateTimeFormat\(|formatAdminDate\(|formatAdminDateTime\(/;
  const offenders: string[] = [];
  for (const dir of readdirSync("app", { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const page = `app/${dir.name}/[token]/page.tsx`;
    if (!existsSync(page)) continue;
    const source = readFileSync(page, "utf8");
    if (!DATE_CALL.test(source)) continue;
    if (/getTenantTimeZone|timeZone/.test(source)) continue;
    offenders.push(page);
  }
  assert.deepEqual(
    offenders,
    [],
    `public pages formatting a date with no zone: ${offenders.join(", ")}`,
  );
});
