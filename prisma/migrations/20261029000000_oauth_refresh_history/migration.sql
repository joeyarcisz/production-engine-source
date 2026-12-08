-- Additive replay history for the existing OAuth connection, containing hashes only.
CREATE TABLE "OAuthConsumedRefreshToken" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "grantId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OAuthConsumedRefreshToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OAuthConsumedRefreshToken_tokenHash_key" ON "OAuthConsumedRefreshToken"("tokenHash");
CREATE INDEX "OAuthConsumedRefreshToken_tenantId_grantId_idx" ON "OAuthConsumedRefreshToken"("tenantId", "grantId");
ALTER TABLE "OAuthConsumedRefreshToken" ADD CONSTRAINT "OAuthConsumedRefreshToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthConsumedRefreshToken" ADD CONSTRAINT "OAuthConsumedRefreshToken_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OAuthGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve the replay evidence retained by the previous server version.
INSERT INTO "OAuthConsumedRefreshToken" ("id", "tenantId", "grantId", "tokenHash", "consumedAt")
SELECT "id" || ':previous-refresh', "tenantId", "id", "previousRefreshTokenHash", CURRENT_TIMESTAMP
FROM "OAuthGrant" WHERE "previousRefreshTokenHash" IS NOT NULL
ON CONFLICT ("tokenHash") DO NOTHING;
