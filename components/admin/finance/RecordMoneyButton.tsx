"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import { MONEY_ROUTES, type MoneyRouteKey } from "@/lib/money-routes";

/**
 * The one door for putting money on the books.
 *
 * Money was a page you could only read. Every way to record something sat a
 * click or two down on another screen: client invoices under Invoices, crew
 * invoices in a project's Wrap, vendor bills and purchase orders under
 * Contacts > Vendors. Each row here is a link to the screen that really
 * creates that record.
 *
 * The page passes only the rows this member may open, decided by the same
 * `decidePathAccess` that guards the destination, so nobody is offered a door
 * that then refuses them.
 */

export default function RecordMoneyButton({ routes }: { routes: MoneyRouteKey[] }) {
  const [open, setOpen] = useState(false);
  if (routes.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Record money
      </button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Record money"
        description="Money in and money out. Each one is recorded where the paperwork for it lives, and shows back here."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          {routes.map((key, index) => {
            const route = MONEY_ROUTES[key];
            return (
              <SourceRow
                key={key}
                name={route.name}
                detail={route.detail}
                action={
                  <Link
                    href={route.href}
                    className={index === 0 ? sheetPrimaryClasses : sheetActionClasses}
                  >
                    {route.label}
                  </Link>
                }
              />
            );
          })}
        </ul>
      </DialogShell>
    </>
  );
}
