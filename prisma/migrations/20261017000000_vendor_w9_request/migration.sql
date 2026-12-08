-- AlterTable
ALTER TABLE "W9Request" ADD COLUMN     "vendorId" TEXT,
ALTER COLUMN "personId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "W9Request_vendorId_status_idx" ON "W9Request"("vendorId", "status");

-- AddForeignKey
ALTER TABLE "W9Request" ADD CONSTRAINT "W9Request_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "W9Request" ADD CONSTRAINT "W9Request_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A W-9 request goes to exactly one payee: a person or a vendor.
ALTER TABLE "W9Request" ADD CONSTRAINT "w9_request_one_payee" CHECK (("personId" IS NULL) <> ("vendorId" IS NULL));
