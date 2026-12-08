CREATE TABLE "RentalItemComponent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "kitItemId" TEXT NOT NULL,
  "memberItemId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "RentalItemComponent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RentalItemComponent_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "RentalItemComponent_not_self_check" CHECK ("kitItemId" <> "memberItemId")
);

CREATE UNIQUE INDEX "RentalItemComponent_tenantId_kitItemId_memberItemId_key"
  ON "RentalItemComponent"("tenantId", "kitItemId", "memberItemId");
CREATE UNIQUE INDEX "RentalItem_tenantId_id_key"
  ON "RentalItem"("tenantId", "id");
CREATE INDEX "RentalItemComponent_tenantId_kitItemId_idx"
  ON "RentalItemComponent"("tenantId", "kitItemId");
CREATE INDEX "RentalItemComponent_tenantId_memberItemId_idx"
  ON "RentalItemComponent"("tenantId", "memberItemId");

ALTER TABLE "RentalItemComponent"
  ADD CONSTRAINT "RentalItemComponent_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RentalItemComponent"
  ADD CONSTRAINT "RentalItemComponent_kitItemId_fkey"
  FOREIGN KEY ("tenantId", "kitItemId") REFERENCES "RentalItem"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RentalItemComponent"
  ADD CONSTRAINT "RentalItemComponent_memberItemId_fkey"
  FOREIGN KEY ("tenantId", "memberItemId") REFERENCES "RentalItem"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
