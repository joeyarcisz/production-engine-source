-- CreateIndex
-- The invoice is the identity of the payment. VendorPaymentState.paid is
-- terminal and canTransitionVendorPayment allows from === to, so a
-- double-submitted "mark paid" replays the whole transaction. This unique is
-- what turns the second write into a no-op instead of a duplicate rate row.
CREATE UNIQUE INDEX "PreferredRateHistory_tenantId_sourceInvoiceId_key" ON "PreferredRateHistory"("tenantId", "sourceInvoiceId");

-- Backfill from payments this workspace already recorded.
--
-- Nothing had ever written PreferredRateHistory, so the vendor page's Pricing
-- Memory panel filled itself from VendorInvoice directly and showed unpaid,
-- disputed and voided invoices as prices that had been paid. Now that the panel
-- reads the real table, every payment already marked paid has to arrive with
-- it, or a workspace that has been paying vendors for months opens the page to
-- an empty list.
--
-- Only rows that reached `paid` with a recorded payment date. NULL paidAt means
-- the state was set without one, and inventing a date is the exact class of
-- untruth this change removes. Category follows the same coalesce as
-- vendorRateCategory() in lib/preferred-rate.ts.
--
-- This selects nothing in any tenant that exists today: there are no vendor
-- invoices anywhere yet. It is here for the workspaces that log one before this
-- deploys, and because a migration that is only correct on an empty database is
-- not correct.
INSERT INTO "PreferredRateHistory" (
  "id", "tenantId", "vendorId", "category", "rateCents", "currency",
  "unitLabel", "paidAt", "sourceInvoiceId", "createdAt"
)
SELECT
  -- Derived from the payment status row rather than gen_random_uuid(), so this
  -- needs no extension and no server-version floor: the test harness applies
  -- every migration to an in-process Postgres, and a function it cannot resolve
  -- would not fail loudly here, it would make startDatabase() return null and
  -- silently skip every database-backed test in the repo.
  'prh_' || ps."id",
  ps."tenantId",
  vi."vendorId",
  COALESCE(v."category", vc."name", 'Uncategorized'),
  vi."amountCents",
  vi."currency",
  NULL,
  ps."paidAt",
  vi."id",
  NOW()
FROM "VendorPaymentStatus" ps
JOIN "VendorInvoice" vi ON vi."id" = ps."vendorInvoiceId"
JOIN "Vendor" v ON v."id" = vi."vendorId"
LEFT JOIN "VendorCategory" vc ON vc."id" = v."categoryId"
WHERE ps."state" = 'paid'
  AND ps."paidAt" IS NOT NULL
ON CONFLICT ("tenantId", "sourceInvoiceId") DO NOTHING;
