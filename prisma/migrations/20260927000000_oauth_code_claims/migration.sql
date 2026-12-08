-- CreateTable
CREATE TABLE "OAuthCodeClaim" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthCodeClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OAuthCodeClaim_tenantId_idx" ON "OAuthCodeClaim"("tenantId");

-- AddForeignKey
ALTER TABLE "OAuthCodeClaim" ADD CONSTRAINT "OAuthCodeClaim_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
