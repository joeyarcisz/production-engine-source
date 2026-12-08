import test from "node:test";
import assert from "node:assert/strict";
import { assertCents, parseUtcInstant, formatInTenantTimeZone } from "../../lib/travel";

test("travel accepts integer cents only", () => {
  assert.doesNotThrow(() => assertCents(12345));
  assert.throws(() => assertCents(12.34), /INVALID_CENTS/);
  assert.throws(() => assertCents(-1), /INVALID_CENTS/);
});

test("travel instants require an explicit UTC offset", () => {
  assert.equal(parseUtcInstant("2026-07-10T12:00:00Z").toISOString(), "2026-07-10T12:00:00.000Z");
  assert.throws(() => parseUtcInstant("2026-07-10T12:00:00"), /INVALID_UTC_INSTANT/);
  assert.match(formatInTenantTimeZone(new Date("2026-07-10T12:00:00Z"), "America/Chicago"), /Jul/);
});
