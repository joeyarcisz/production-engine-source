"use client";

import { useState } from "react";
import Link from "next/link";

import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/**
 * The one door for raising a crew invoice from the Crew Invoices list.
 *
 * The list had no add control at all, while the ways to raise one were
 * scattered: the bare document route, a project's Documents tab, and the
 * Invoice link beside each name on a project's Crew tab. They now sit behind
 * one "Add a crew invoice" button on the list header, one row per real way in.
 *
 * A crew invoice is a document, and creating one needs the `documents`
 * section, so the button is drawn only when `canCreate` is true; every way in
 * ends on `/app/documents/new?template=crew-invoice`. The roster path also
 * opens a project first, so its row is drawn only when `canOpenProjects` is
 * true. This mirrors RecordMoneyButton: no permitted door, no button.
 */
export default function CrewInvoiceAddButton({
  canCreate,
  canOpenProjects,
}: {
  canCreate: boolean;
  canOpenProjects: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!canCreate) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Add a crew invoice
      </button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Add a crew invoice"
        description="A crew invoice bills one person for their days on a project. Pick how you want to start."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          <SourceRow
            name="Bill one person"
            detail="Choose the project and the crew member. Their booked days, rate and kit fee fill in, and you get a draft to review before it goes out."
            action={
              <Link
                href="/app/documents/new?template=crew-invoice"
                className={sheetPrimaryClasses}
              >
                New invoice
              </Link>
            }
          />
          {canOpenProjects ? (
            <SourceRow
              name="Start from a project's crew"
              detail="Open the project, go to its Crew tab, and choose Invoice next to a name. Everything from that person's booking fills in for you."
              action={
                <Link
                  href="/app/production/projects"
                  className={sheetActionClasses}
                >
                  Open projects
                </Link>
              }
            />
          ) : null}
        </ul>
      </DialogShell>
    </>
  );
}
