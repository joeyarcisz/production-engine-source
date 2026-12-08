-- A labor hot cost (overtime, a meal penalty, an extra day player) paid on a crew bill.
ALTER TABLE "HotCostEntry" ADD COLUMN "paidOnCrewInvoiceId" TEXT;
