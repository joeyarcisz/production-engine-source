-- CreateTable
CREATE TABLE "GoogleSheetsWorkbook" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "spreadsheetId" TEXT NOT NULL,
    "spreadsheetUrl" TEXT NOT NULL,
    "tabRowCounts" JSONB NOT NULL DEFAULT '{}',
    "tabHashes" JSONB NOT NULL DEFAULT '{}',
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncStartedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleSheetsWorkbook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoogleSheetsWorkbook_tenantId_key" ON "GoogleSheetsWorkbook"("tenantId");

-- AddForeignKey
ALTER TABLE "GoogleSheetsWorkbook" ADD CONSTRAINT "GoogleSheetsWorkbook_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
