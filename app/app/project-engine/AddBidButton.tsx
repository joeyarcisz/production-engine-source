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
 * The one door for starting a bid.
 *
 * The Pipeline header offered "New Job" and nothing else, while the other two
 * ways to start (AI Estimate and Price a Brief) lived only in the tab strip.
 * All three write a brief, and every brief that is not archived shows on this
 * list, so all three are rows here. They are one decision: how much do you
 * have from the client, and how fast do you need a number.
 */
export default function AddBidButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Add a bid
      </button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Add a bid"
        description="Every deal starts as a brief and lands on this list. Pick how you want to start."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          <SourceRow
            name="File the job"
            detail="You know the client, the contact, the dates and the budget range. Enter them once and the deal is in your pipeline, ready to scope and price."
            action={
              <Link href="/app/project-engine/new" className={sheetPrimaryClasses}>
                New job
              </Link>
            }
          />
          <SourceRow
            name="Get a number fast"
            detail="Describe the job in a sentence or two. You get three priced paths, Minimum, Recommended and Premium, each saved as an estimate."
            action={
              <Link href="/app/estimator" className={sheetActionClasses}>
                AI estimate
              </Link>
            }
          />
          <SourceRow
            name="The client sent a brief"
            detail="Paste their email or upload the PDF, deck or sheet. You get one scope of work with a Low, Base and High read."
            action={
              <Link href="/app/estimator/intake" className={sheetActionClasses}>
                Price a brief
              </Link>
            }
          />
        </ul>
      </DialogShell>
    </>
  );
}
