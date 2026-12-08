"use client";

import { useState } from "react";
import AddWithImportSheet from "@/components/admin/AddWithImportSheet";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import { NewClientForm } from "./ClientForms";

/**
 * The one door for getting clients onto this list.
 *
 * The page used to offer a single name field under the list, below the fold
 * on any workspace with a real client book, and no way to bring in the list a
 * producer already keeps. "Add clients" now opens one sheet: import a
 * spreadsheet (workspace admins, same gate as the route) or type one in, which
 * opens the name form right under the heading.
 */
export default function ClientsAddPanel({ canImport }: { canImport: boolean }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [typing, setTyping] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-[0.04em]">
          Clients
        </h1>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={sheetPrimaryClasses}
        >
          Add clients
        </button>
      </div>

      {typing ? (
        <section className="mt-6 border border-card-border p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="m-0 font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.06em] text-muted">
              New client
            </h2>
            <button
              type="button"
              onClick={() => setTyping(false)}
              className={sheetActionClasses}
            >
              Done
            </button>
          </div>
          <NewClientForm />
        </section>
      ) : null}

      <AddWithImportSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Add clients"
        description="Bring in the client list you already keep, or type one in. Contacts, opportunities and estimates all hang off a client."
        canImport={canImport}
        importKind="clients"
        importRowName="A spreadsheet of clients"
        importTitle="Import clients"
        importSummary="The companies and people you bill. A client that is already here is matched by name and keeps its name and any notes you typed, so the same file is safe to upload twice."
        importColumns="Name (or Client, Company, Customer) and Notes"
      >
        <SourceRow
          name="Just one client"
          detail="Type the client's name. Add their contacts and notes on the client page."
          action={
            <button
              type="button"
              onClick={() => {
                setSheetOpen(false);
                setTyping(true);
              }}
              className={canImport ? sheetActionClasses : sheetPrimaryClasses}
            >
              Type one in
            </button>
          }
        />
      </AddWithImportSheet>
    </>
  );
}
