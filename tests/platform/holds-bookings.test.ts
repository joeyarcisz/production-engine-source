import test from "node:test";
import assert from "node:assert/strict";
import { canTransitionHold, holdConfirmationAction } from "../../lib/hold-status-machine";
import { windowsOverlap, resourceBelongsToTenant } from "../../lib/booking-resource";

test("hold confirmation is idempotent and terminal", () => {
  assert.equal(holdConfirmationAction("pending", false), "create");
  assert.equal(holdConfirmationAction("confirmed", true), "return-existing");
  assert.throws(() => holdConfirmationAction("confirmed", false));
  assert.equal(canTransitionHold("pending", "confirmed"), true);
  assert.equal(canTransitionHold("confirmed", "released"), true);
});

test("adjacent booking windows do not conflict but overlap does", () => {
  const a = new Date("2026-07-10T12:00:00Z"), b = new Date("2026-07-10T14:00:00Z");
  assert.equal(windowsOverlap(a, b, b, new Date("2026-07-10T16:00:00Z")), false);
  assert.equal(windowsOverlap(a, b, new Date("2026-07-10T13:59:59Z"), new Date("2026-07-10T16:00:00Z")), true);
});

test("resource resolver rejects cross-tenant ids", async () => {
  const delegate = { findFirst: async ({ where }: { where: { tenantId: string } }) => where.tenantId === "tenant-a" ? { id: "resource" } : null };
  const db = { crewMember: delegate, castMember: delegate, vendor: delegate, location: delegate, gearItem: delegate, travelBooking: delegate };
  assert.equal(await resourceBelongsToTenant(db, "tenant-a", "VENDOR", "resource"), true);
  assert.equal(await resourceBelongsToTenant(db, "tenant-b", "VENDOR", "resource"), false);
});
