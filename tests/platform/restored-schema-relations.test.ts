import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("live donor modules restore their typed schema relations", async () => {
  const [schema, migration] = await Promise.all([
    read("prisma/schema.prisma"),
    read(
      "prisma/migrations/20260813000000_restored_schema_relations/migration.sql",
    ),
  ]);

  assert.match(schema, /vendorQuotes\s+VendorQuote\[\]/);
  assert.match(schema, /clientInvoices\s+ClientInvoice\[\]/);
  assert.match(schema, /holds\s+Hold\[\][^\n]+HoldCrewMember/);
  assert.match(schema, /bookingsLocked\s+Booking\[\][^\n]+BookingStandingCardAtLock/);
  assert.match(schema, /commitmentLedgerEntries\s+CommitmentLedgerEntry\[\][^\n]+CommitmentLedgerCrewCall/);
  assert.match(schema, /fundingMilestone\s+FundingMilestone\?[^\n]+RevenueLedgerFundingMilestone/);
  assert.match(schema, /ledgerEntry\s+CommitmentLedgerEntry\?[^\n]+HotCostLedgerEntry/);

  assert.match(migration, /ADD COLUMN "briefId" TEXT/);
  assert.match(migration, /Booking_standingRateCardIdAtLock_fkey/);
  assert.match(migration, /CommitmentLedgerEntry_bookingId_fkey/);
  assert.match(migration, /CommitmentLedgerEntry_crewCallId_fkey/);
  assert.match(migration, /CommitmentLedgerEntry_changeOrderId_fkey/);
  assert.match(migration, /RevenueLedgerEntry_fundingMilestoneId_fkey/);
  assert.match(migration, /HotCostEntry_ledgerEntryId_fkey/);
});
