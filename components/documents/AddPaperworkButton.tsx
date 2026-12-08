"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/** Creation sources stay separate from the workspace's saved documents. */
export default function AddPaperworkButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Create document
      </button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Create document"
        description="Choose a starting point. Your saved drafts and completed documents stay in My documents."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          <SourceRow
            name="Production template"
            detail="Search for a shot list, budget, call sheet, or another form, then fill it out."
            action={
              <Link href="/app/documents/templates" className={sheetPrimaryClasses}>
                Search templates
              </Link>
            }
          />
          <SourceRow
            name="For a project"
            detail="Open the project's Documents tab. Paperwork raised there is filed against that job and still shows on this list."
            action={
              <Link href="/app/production/projects" className={sheetActionClasses}>
                Open Projects
              </Link>
            }
          />
          <SourceRow
            name="Invoice or signature request"
            detail="Create an invoice or prepare an agreement for a recipient."
            action={
              <Link href="/app/documents/new" className={sheetActionClasses}>
                Choose document type
              </Link>
            }
          />
        </ul>
      </DialogShell>
    </>
  );
}
