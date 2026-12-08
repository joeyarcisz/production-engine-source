"use client";

import { useState } from "react";
import Link from "next/link";
import AddWithImportSheet from "@/components/admin/AddWithImportSheet";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/**
 * The Vendors page's one door, twin of the Contacts and Crew add sheets.
 *
 * The page offered "New vendor" in up to three places, and every one of them
 * led to the same one-at-a-time form, while the list importer sat under
 * System > Import. Both routes now sit in one sheet behind one button.
 */
export default function AddVendorsButton({
  canImport,
}: {
  canImport: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Add vendors
      </button>
      <AddWithImportSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add vendors"
        description="Rental houses, labs, caterers, insurers, post facilities. Anyone you raise a purchase order against."
        canImport={canImport}
        importKind="vendors"
        importRowName="A spreadsheet of vendors"
        importTitle="Import a vendor list"
        importSummary="Upload the vendor list you already keep in a spreadsheet, saved as a CSV. Categories in the file become your vendor categories."
        importColumns="Name or Company, Category, Contact, Email, Phone, Notes, and an optional ID"
      >
        <SourceRow
          name="Just one vendor"
          detail="Name is the only field it needs. Category, contact, and notes can be filled in later."
          action={
            <Link
              href="/app/vendors/new"
              className={canImport ? sheetActionClasses : sheetPrimaryClasses}
            >
              Type one in
            </Link>
          }
        />
      </AddWithImportSheet>
    </>
  );
}
