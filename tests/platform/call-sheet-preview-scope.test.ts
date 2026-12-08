import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * These print bodies are nested async Server Components: React renders them in
 * a LATER pass, after the calling page's tenant scope has unwound, so they must
 * re-enter scope from their own already-authorized row or every deferred read
 * inside fails closed.
 *
 * The re-entry now also carries the workspace's timezone. That is not cosmetic:
 * `withTenant({ tenantId })` builds a FRESH context, so a re-entry without the
 * zone silently reset every date on the document to UTC, and /cs and /tcs are
 * public token views with no session to have stamped one in the first place.
 * Both halves are asserted so neither can be dropped alone.
 */
test("call sheet print child re-enters tenant scope for deferred rendering", () => {
  const source = readFileSync("lib/call-sheet-print.tsx", "utf8");
  assert.match(source, /export async function CallSheetPrintBody/);
  // Scope is resolved from the authorized row, never from ambient state.
  assert.match(source, /const tenantId = props\.callSheet\.tenantId/);
  assert.match(source, /withTenant\(\{ tenantId \}, \(\) => getTenantTimeZone\(\)\)/);
  assert.match(source, /withTenant\(\{ tenantId, timezone: timeZone \}/);
  assert.match(source, /CallSheetPrintBodyInner\(\{ \.\.\.props, timeZone \}\)/);
  // The point of the assertions below is that the deferred reads sit INSIDE
  // CallSheetPrintBodyInner, i.e. inside the withTenant scope above. The shoot
  // day list moved out to lib/call-sheet-days (getProjectShootDays), which is
  // still a scoped findMany and is still called from the inner body.
  assert.match(source, /getProjectShootDays\(callSheet\.project\.id\)/);
  assert.match(
    readFileSync("lib/call-sheet-days.ts", "utf8"),
    /prisma\.callSheet\.findMany/,
  );
  assert.match(source, /prisma\.lodgingBooking\.findMany/);
});

test("talent call sheet print child re-enters tenant scope for deferred rendering", () => {
  const source = readFileSync("lib/talent-call-sheet-print.tsx", "utf8");
  assert.match(source, /export async function TalentCallSheetPrintBody/);
  assert.match(source, /const tenantId = props\.tcs\.tenantId/);
  assert.match(source, /withTenant\(\{ tenantId \}, \(\) => getTenantTimeZone\(\)\)/);
  assert.match(source, /withTenant\(\{ tenantId, timezone: timeZone \}/);
  assert.match(source, /TalentCallSheetPrintBodyInner\(\{ \.\.\.props, timeZone \}\)/);
  assert.match(source, /getWorkspaceBrand\(\)/);
});
