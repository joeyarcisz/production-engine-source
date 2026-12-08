ALTER TABLE "VendorCommitment"
  ADD CONSTRAINT "VendorCommitment_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorInvoice"
  ADD CONSTRAINT "VendorInvoice_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
