"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses } from "@/components/admin/AddSheetParts";
import {
  isSafariBrowser,
  openDrivePicker,
  SAFARI_DRIVE_PICKER_NOTE,
} from "@/components/system/GoogleDrivePicker";
import { displayErrorMessage } from "@/lib/safe-error";

/** What budget/sheets returns for an import: the Excel import's preview. */
export interface SheetsImportPreview {
  fileName: string;
  rows: unknown[];
  errors: string[];
}

/**
 * Three verbs, one button. The budget goes out to Google Sheets in AICP layout
 * with fringes and actuals filled in, comes back in from any AICP sheet, or
 * downloads as .xlsx for anyone off Google.
 */
export function GoogleSheetsMenu({
  projectId,
  buttonClassName,
  onImportPreview,
}: {
  projectId: string;
  buttonClassName: string;
  onImportPreview: (preview: SheetsImportPreview) => void;
}) {
  const api = `/api/production/projects/${projectId}/budget/sheets`;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"open" | "import" | null>(null);
  const [error, setError] = useState<{ text: string; connect: boolean } | null>(null);

  async function post(body: object) {
    const res = await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError({
        text: typeof data.error === "string" ? data.error : "Google Sheets didn't respond. Try again.",
        connect: data.code === "google_not_connected",
      });
      return null;
    }
    return data;
  }

  async function openInSheets() {
    setError(null);
    setBusy("open");
    // Open the tab now, inside the click, so the popup blocker allows it.
    const tab = window.open("about:blank", "_blank");
    try {
      const data = await post({ action: "open" });
      if (data?.url) {
        if (tab) tab.location.href = data.url;
        else window.location.href = data.url;
        setOpen(false);
      } else {
        tab?.close();
      }
    } catch (e) {
      tab?.close();
      setError({ text: displayErrorMessage(e, "Google Sheets didn't respond. Try again."), connect: false });
    } finally {
      setBusy(null);
    }
  }

  async function importFromSheets() {
    setError(null);
    setBusy("import");
    try {
      const [picked] = await openDrivePicker({ spreadsheet: true });
      if (!picked) return;
      const data = await post({ action: "import", fileId: picked.id });
      if (data) {
        setOpen(false);
        onImportPreview({ fileName: data.fileName, rows: data.rows ?? [], errors: data.errors ?? [] });
      }
    } catch (e) {
      const safari = typeof navigator !== "undefined" && isSafariBrowser(navigator.userAgent);
      setError({
        text: safari ? SAFARI_DRIVE_PICKER_NOTE : displayErrorMessage(e, "Google Drive could not be opened. Try again."),
        connect: false,
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClassName}>
        Google Sheets
      </button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Google Sheets"
        description="AICP layout both ways. Fringes and actuals come filled in."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="Open in Google Sheets"
            detail="A fresh AICP sheet in your Drive, ready to share with the agency."
            action={
              <button type="button" disabled={busy !== null} onClick={openInSheets} className={sheetActionClasses}>
                {busy === "open" ? "Opening..." : "Open"}
              </button>
            }
          />
          <SourceRow
            name="Import from Google Sheets"
            detail="Pick any AICP budget sheet. You review every line before it's saved."
            action={
              <button type="button" disabled={busy !== null} onClick={importFromSheets} className={sheetActionClasses}>
                {busy === "import" ? "Reading..." : "Import"}
              </button>
            }
          />
          <SourceRow
            name="Download AICP file"
            detail="The same sheet as .xlsx, for Excel or email."
            action={
              <a href={api} download className={sheetActionClasses}>
                Download
              </a>
            }
          />
        </ul>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-400 border border-red-400/40 bg-red-400/10 px-3 py-2">
            {error.text}{" "}
            {error.connect && (
              <Link href="/app/system/integrations" className="underline">
                Connect Google
              </Link>
            )}
          </p>
        )}
      </DialogShell>
    </>
  );
}
