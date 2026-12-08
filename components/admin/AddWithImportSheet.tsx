"use client";

import { useState } from "react";
import DialogShell from "@/components/admin/DialogShell";
import BulkImportCard from "@/components/admin/BulkImportCard";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/**
 * The add sheet for a list that has a spreadsheet importer (Vendors,
 * Locations, Clients, Gear): an "import a list" row that runs BulkImportCard in place, then
 * whatever other routes the page passes as rows.
 *
 * Both importers existed only under System > Import, where nobody standing on
 * the list itself would look for them. The import route is workspace-admin
 * only (requireAdminUser({ adminOnly })), so the page passes `canImport` and
 * the row is left out for everyone else rather than offered and then refused.
 */
const IMPORT_CARD_TITLE: Record<"vendors" | "locations" | "clients" | "gear", string> = {
  vendors: "Vendors",
  locations: "Locations",
  clients: "Clients",
  gear: "Gear",
};

export default function AddWithImportSheet({
  open,
  onClose,
  title,
  description,
  canImport,
  importKind,
  importRowName,
  importTitle,
  importSummary,
  importColumns,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  canImport: boolean;
  importKind: "vendors" | "locations" | "clients" | "gear";
  /** Row heading on the sheet, e.g. "A spreadsheet of vendors". */
  importRowName: string;
  /** Heading of the in-place import view. */
  importTitle: string;
  importSummary: string;
  importColumns: string;
  /** The page's other routes in, as SourceRow elements. */
  children: React.ReactNode;
}) {
  const [importing, setImporting] = useState(false);

  function close() {
    setImporting(false);
    onClose();
  }

  return (
    <DialogShell
      open={open}
      onClose={close}
      title={importing ? importTitle : title}
      description={importing ? undefined : description}
      maxWidthClass="max-w-2xl"
    >
      {importing ? (
        <div className="space-y-4">
          <BulkImportCard
            kind={importKind}
            title={IMPORT_CARD_TITLE[importKind]}
            summary={importSummary}
            recognizedColumns={importColumns}
          />
          <div className="flex justify-between gap-2">
            <button
              type="button"
              onClick={() => setImporting(false)}
              className={sheetActionClasses}
            >
              Back
            </button>
            <button
              type="button"
              onClick={close}
              className={sheetPrimaryClasses}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <ul className="-my-1 divide-y divide-card-border">
          {canImport ? (
            <SourceRow
              name={importRowName}
              detail="Save the list you already keep as a CSV and upload it. Nothing needs reformatting, and uploading the same file twice never duplicates a row."
              action={
                <button
                  type="button"
                  onClick={() => setImporting(true)}
                  className={sheetPrimaryClasses}
                >
                  Import a list
                </button>
              }
            />
          ) : null}
          {children}
        </ul>
      )}
    </DialogShell>
  );
}
