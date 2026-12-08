-- Collecting a deposit, rather than recording that one arrived.
--
-- The deposit invoice already existed: the `deposit` billing action builds it
-- off the contract and files an expected revenue-ledger row. What did not
-- exist was any way for the client to PAY it. FundingStatus.depositReceived
-- was a checkbox a producer ticked by hand after a check cleared, and the
-- money layer's own audit called this out as "no Stripe collection wired".
--
-- Two additive changes, no backfill, no existing row rewritten.

-- AlterTable
-- `isDeposit` marks the invoice the deposit action produced. It is a new
-- column rather than a reuse of `billingMilestoneKey` because that column
-- names a milestone inside a LOCKED billing schedule and is read by schedule
-- reconciliation; a deposit is billed off the contract with no schedule at
-- all, so sharing the column would make a deposit look like a milestone the
-- schedule never allocated. Default false: every invoice that exists today is
-- correctly not a deposit.
--
-- The pay-link columns are the ApprovalToken.token pattern applied to an
-- invoice: 64 hex from lib/tokens.ts, expiry, revoke. The Stripe ids are for
-- reconciliation against the dashboard only. The payment itself lands as an
-- ordinary ClientInvoicePayment row, so nothing downstream of the ledger has
-- to know whether the cash arrived by card or by check.
ALTER TABLE "ClientInvoice" ADD COLUMN     "isDeposit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "payToken" TEXT,
ADD COLUMN     "payTokenExpiresAt" TIMESTAMP(3),
ADD COLUMN     "payTokenRevokedAt" TIMESTAMP(3),
ADD COLUMN     "stripeCheckoutSessionId" TEXT,
ADD COLUMN     "stripePaymentIntentId" TEXT;

-- CreateTable
-- The workspace's OWN Stripe account, connected so it can be paid. The
-- opposite direction from Tenant.stripeCustomerId, which is what the
-- workspace pays Production Engine. Connect Standard with direct charges: the
-- production company is merchant of record on its own account, so disputes,
-- refunds, payouts and tax reporting stay with it and this product never
-- holds client money.
--
-- No secret column. `stripeAccountId` is a reference that is useless without
-- the platform's own API key, which is why this table needs none of
-- QuickBooksConnection's encrypted-token machinery.
CREATE TABLE "TenantPaymentAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "stripeAccountId" TEXT NOT NULL,
    "chargesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "detailsSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "disabledReason" TEXT,
    "connectedAt" TIMESTAMP(3),
    "statusSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantPaymentAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
-- Global unique, not tenant-scoped, and deliberately so: the Connect webhook
-- arrives tenant-blind carrying only this id, so the row is what names the
-- workspace. Same exemption class as Contact.schedulerEventId, recorded in
-- GLOBAL_UNIQUE_ALLOWLIST in scripts/check-tenancy.mjs.
CREATE UNIQUE INDEX "TenantPaymentAccount_stripeAccountId_key" ON "TenantPaymentAccount"("stripeAccountId");

-- CreateIndex
-- One connected account per workspace, the QuickBooksConnection convention.
CREATE UNIQUE INDEX "TenantPaymentAccount_tenantId_key" ON "TenantPaymentAccount"("tenantId");

-- CreateIndex
-- The token IS the tenant resolution, the documented ApprovalToken.token
-- exemption to the no-global-unique rule.
CREATE UNIQUE INDEX "ClientInvoice_payToken_key" ON "ClientInvoice"("payToken");

-- AddForeignKey
-- Cascade: deleting a workspace takes its payout-account reference with it.
-- Nothing of value is lost, the Stripe account itself belongs to the company
-- and survives independently of this row.
ALTER TABLE "TenantPaymentAccount" ADD CONSTRAINT "TenantPaymentAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
