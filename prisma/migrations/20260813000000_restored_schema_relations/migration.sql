-- Restore donor relations now that their parent modules are live.

ALTER TABLE "VendorQuote"
  ADD COLUMN "briefId" TEXT;

ALTER TABLE "Hold"
  ADD COLUMN "crewMemberId" TEXT,
  ADD COLUMN "castMemberId" TEXT,
  ADD COLUMN "vendorId" TEXT,
  ADD COLUMN "locationId" TEXT;

ALTER TABLE "Booking"
  ADD COLUMN "vendorId" TEXT,
  ADD COLUMN "locationId" TEXT,
  ADD COLUMN "standingRateCardIdAtLock" TEXT;

CREATE INDEX "VendorQuote_tenantId_briefId_idx"
  ON "VendorQuote"("tenantId", "briefId");

CREATE INDEX "Hold_tenantId_crewMemberId_idx"
  ON "Hold"("tenantId", "crewMemberId");
CREATE INDEX "Hold_tenantId_castMemberId_idx"
  ON "Hold"("tenantId", "castMemberId");
CREATE INDEX "Hold_tenantId_vendorId_idx"
  ON "Hold"("tenantId", "vendorId");
CREATE INDEX "Hold_tenantId_locationId_idx"
  ON "Hold"("tenantId", "locationId");

CREATE INDEX "Booking_tenantId_vendorId_idx"
  ON "Booking"("tenantId", "vendorId");
CREATE INDEX "Booking_tenantId_locationId_idx"
  ON "Booking"("tenantId", "locationId");
CREATE INDEX "Booking_tenantId_standingRateCardIdAtLock_idx"
  ON "Booking"("tenantId", "standingRateCardIdAtLock");

CREATE INDEX "CommitmentLedgerEntry_tenantId_bookingId_idx"
  ON "CommitmentLedgerEntry"("tenantId", "bookingId");
CREATE INDEX "CommitmentLedgerEntry_tenantId_crewCallId_idx"
  ON "CommitmentLedgerEntry"("tenantId", "crewCallId");
CREATE INDEX "CommitmentLedgerEntry_tenantId_changeOrderId_idx"
  ON "CommitmentLedgerEntry"("tenantId", "changeOrderId");
CREATE INDEX "CommitmentLedgerEntry_tenantId_hotCostEntryId_idx"
  ON "CommitmentLedgerEntry"("tenantId", "hotCostEntryId");

CREATE INDEX "RevenueLedgerEntry_tenantId_fundingMilestoneId_idx"
  ON "RevenueLedgerEntry"("tenantId", "fundingMilestoneId");

CREATE UNIQUE INDEX "HotCostEntry_tenantId_ledgerEntryId_key"
  ON "HotCostEntry"("tenantId", "ledgerEntryId");
CREATE UNIQUE INDEX "CommitmentLedgerEntry_tenantId_id_key"
  ON "CommitmentLedgerEntry"("tenantId", "id");

ALTER TABLE "VendorQuote"
  ADD CONSTRAINT "VendorQuote_briefId_fkey"
  FOREIGN KEY ("briefId") REFERENCES "Brief"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClientInvoice"
  ADD CONSTRAINT "ClientInvoice_contactId_fkey"
  FOREIGN KEY ("contactId") REFERENCES "Contact"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Hold"
  ADD CONSTRAINT "Hold_crewMemberId_fkey"
  FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_castMemberId_fkey"
  FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "Location"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_crewMemberId_fkey"
  FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Booking_castMemberId_fkey"
  FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Booking_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Booking_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "Location"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Booking_standingRateCardIdAtLock_fkey"
  FOREIGN KEY ("standingRateCardIdAtLock") REFERENCES "PersonRateCard"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CommitmentLedgerEntry"
  ADD CONSTRAINT "CommitmentLedgerEntry_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CommitmentLedgerEntry_crewCallId_fkey"
  FOREIGN KEY ("crewCallId") REFERENCES "CrewCall"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CommitmentLedgerEntry_changeOrderId_fkey"
  FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "HotCostEntry"
  ADD CONSTRAINT "HotCostEntry_ledgerEntryId_fkey"
  FOREIGN KEY ("tenantId", "ledgerEntryId")
  REFERENCES "CommitmentLedgerEntry"("tenantId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RevenueLedgerEntry"
  ADD CONSTRAINT "RevenueLedgerEntry_fundingMilestoneId_fkey"
  FOREIGN KEY ("fundingMilestoneId") REFERENCES "FundingMilestone"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
