"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import { UpstreamNotice } from "@/components/vendors/CreatePanel";
import {
  VendorQuoteFields,
  type ProjectOption,
  type VendorOption,
} from "@/components/vendors/LogVendorQuoteForm";

/**
 * The Quotes list's one door, twin of the Contacts, Crew, and Crew Invoices
 * add sheets.
 *
 * A quote used to be logged from a form that sat open at the top of the list,
 * a different shape from every sibling page's header button. The ways in are
 * the same two the queue already had: write the price down yourself, or open
 * the job whose Budget tab brings you back here scoped to it. Both now sit in
 * one sheet behind one button.
 *
 * Creating a quote is admin-only (POST /api/vendor-quotes runs
 * requireAdminUser({ adminOnly: true })), so the page passes `canCreate` and
 * the button is drawn only for an admin rather than offered and then refused.
 * The roster path opens a project first, so its row follows `canOpenProjects`.
 *
 * "Log a quote" has no route of its own: the form posts in place, so the row's
 * action swaps the sheet body to the form, the same in-place move the import
 * sheet makes. A quote needs a vendor, so with none the sheet points at the
 * vendor form instead of an empty one.
 */
export default function AddQuoteButton({
  canCreate,
  canOpenProjects,
  vendors,
  projects,
  defaultProjectId,
  defaultVendorId,
  autoOpen = false,
}: {
  canCreate: boolean;
  canOpenProjects: boolean;
  vendors: VendorOption[];
  projects: ProjectOption[];
  defaultProjectId?: string;
  defaultVendorId?: string;
  /**
   * Open straight to the form. Set when the page is opened for one vendor
   * (?vendor=<id>, from a project's Budget tab), so the deep link still lands
   * on the form pre-filled the way the old inline panel did.
   */
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [logging, setLogging] = useState(autoOpen && vendors.length > 0);

  if (!canCreate) return null;

  function close() {
    setLogging(false);
    setOpen(false);
  }

  const hasVendors = vendors.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Add a quote
      </button>
      <DialogShell
        open={open}
        onClose={close}
        title={logging ? "Log a vendor quote" : "Add a quote"}
        description={
          logging
            ? "Record a price a vendor gave you. Nothing is sent to the vendor and no money is committed."
            : "A quote is a price a vendor gave you, written down before you book anyone. Pick how you want to start."
        }
        maxWidthClass="max-w-2xl"
      >
        {!hasVendors ? (
          <UpstreamNotice
            title="You need a vendor before you can log a quote."
            detail="A quote belongs to the company that sent it. Add that company first, then come back and record what they charge."
            actionLabel="Add a vendor"
            href="/app/vendors/new"
          />
        ) : logging ? (
          <div className="space-y-4">
            <VendorQuoteFields
              vendors={vendors}
              projects={projects}
              defaultProjectId={defaultProjectId}
              defaultVendorId={defaultVendorId}
              onDone={close}
            />
            <button
              type="button"
              onClick={() => setLogging(false)}
              className={sheetActionClasses}
            >
              Back
            </button>
          </div>
        ) : (
          <ul className="-my-1 divide-y divide-card-border">
            <SourceRow
              name="Log a quote"
              detail="Write down the price a vendor gave you: the vendor, what it covers, and the number. Tie it to a project if you want to turn it into a booking later."
              action={
                <button
                  type="button"
                  onClick={() => setLogging(true)}
                  className={sheetPrimaryClasses}
                >
                  Write it down
                </button>
              }
            />
            {canOpenProjects ? (
              <SourceRow
                name="Comparing bids for one job?"
                detail="Open the job and use its Budget tab. It brings you back here with that job's quotes only, so you can set two bids on the same scope side by side."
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
        )}
      </DialogShell>
    </>
  );
}
