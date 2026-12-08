import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dateKeyInTimeZone,
  deriveClientInvoiceDisplayStatus,
  deriveOpenInvoiceStatus,
  isPastDueInTimeZone,
} from "../../lib/client-invoice-payment";

test("overdue state changes on the tenant's local midnight, not host UTC midnight", () => {
  const dueAt = new Date("2026-08-01T12:00:00.000Z");
  const beforeChicagoMidnight = new Date("2026-08-02T04:59:59.000Z");
  const afterChicagoMidnight = new Date("2026-08-02T05:00:01.000Z");

  assert.equal(dateKeyInTimeZone(beforeChicagoMidnight, "America/Chicago"), "2026-08-01");
  assert.equal(dateKeyInTimeZone(beforeChicagoMidnight, "UTC"), "2026-08-02");
  assert.equal(
    isPastDueInTimeZone(dueAt, beforeChicagoMidnight, "America/Chicago"),
    false,
  );
  assert.equal(
    deriveOpenInvoiceStatus({
      dueAt,
      now: beforeChicagoMidnight,
      timeZone: "America/Chicago",
    }),
    "sent",
  );
  assert.equal(
    deriveOpenInvoiceStatus({
      dueAt,
      now: afterChicagoMidnight,
      timeZone: "America/Chicago",
    }),
    "overdue",
  );
});

test("a partial receipt does not hide a tenant-local overdue balance", () => {
  assert.equal(
    deriveClientInvoiceDisplayStatus({
      status: "sent",
      receivedCents: 4_000,
      balanceCents: 6_825,
      dueAt: new Date("2026-08-01T12:00:00.000Z"),
      now: new Date("2026-08-02T05:00:01.000Z"),
      timeZone: "America/Chicago",
    }),
    "overdue",
  );
  assert.equal(
    deriveClientInvoiceDisplayStatus({
      status: "sent",
      receivedCents: 4_000,
      balanceCents: 6_825,
      dueAt: new Date("2026-08-01T12:00:00.000Z"),
      now: new Date("2026-08-02T04:59:59.000Z"),
      timeZone: "America/Chicago",
    }),
    "partially_paid",
  );
});
