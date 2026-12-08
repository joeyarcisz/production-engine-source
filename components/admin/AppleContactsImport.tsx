"use client";

import { useState } from "react";
import {
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * Direct import from Apple Contacts, inside the Add contacts sheet.
 *
 * Two steps, one panel: sign in to iCloud, then pick everyone or one list.
 * The Apple ID and app-specific password stay in this component's state and
 * ride along on each request to /api/admin/contacts/icloud. They are never
 * saved, here or on the server, and they are gone when the panel closes.
 */

export interface AppleImportSummary {
  fetched: number;
  created: number;
  filled: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

interface AppleList {
  id: string;
  name: string;
  count: number;
}

interface AddressBook {
  total: number;
  lists: AppleList[];
}

const APP_PASSWORD_URL = "https://account.apple.com/account/manage";
const CONNECT_FAILED = "Apple Contacts could not be reached. Try again.";
const IMPORT_FAILED = "The import did not complete. Try again.";
const ALL_CONTACTS = "";

const inputClass =
  "w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome";
const labelClass =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export default function AppleContactsImport({
  onCancel,
  onImported,
}: {
  onCancel: () => void;
  onImported: (summary: AppleImportSummary, source: string) => void;
}) {
  const [appleId, setAppleId] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [book, setBook] = useState<AddressBook | null>(null);
  const [choice, setChoice] = useState(ALL_CONTACTS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(mode: "lists" | "import", fallback: string) {
    const res = await fetch("/api/admin/contacts/icloud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        appleId,
        appPassword,
        listId: choice === ALL_CONTACTS ? null : choice,
      }),
    });
    if (!res.ok) throw new ApiMessageError(await readApiError(res, fallback));
    return res.json();
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setBook((await post("lists", CONNECT_FAILED)) as AddressBook);
    } catch (e) {
      setError(displayErrorMessage(e, CONNECT_FAILED));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (busy || !book) return;
    setBusy(true);
    setError(null);
    try {
      const summary = (await post("import", IMPORT_FAILED)) as AppleImportSummary;
      const list = book.lists.find((candidate) => candidate.id === choice);
      onImported(
        summary,
        list ? `your Apple Contacts list ${list.name}` : "Apple Contacts",
      );
    } catch (e) {
      setError(displayErrorMessage(e, IMPORT_FAILED));
    } finally {
      setBusy(false);
    }
  }

  const errorLine = error ? (
    <div
      role="alert"
      className="rounded-sm border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-300"
    >
      {error}
    </div>
  ) : null;

  if (book) {
    const options = [
      { id: ALL_CONTACTS, name: "All contacts", count: book.total },
      ...book.lists,
    ];
    return (
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-muted">
          Import everyone, or only one of your lists.
        </p>
        <ul className="max-h-72 divide-y divide-card-border overflow-y-auto border-y border-card-border">
          {options.map((option) => (
            <li key={option.id}>
              <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
                <span className="flex items-center gap-3 text-sm text-white">
                  <input
                    type="radio"
                    name="apple-contacts-choice"
                    checked={choice === option.id}
                    onChange={() => setChoice(option.id)}
                    disabled={busy}
                  />
                  {option.name}
                </span>
                <span className="text-xs tabular-nums text-muted">
                  {option.count.toLocaleString()}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {errorLine}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={sheetActionClasses}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={runImport}
            disabled={busy}
            className={sheetPrimaryClasses}
          >
            {busy ? "Importing..." : "Import"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={connect} className="space-y-4">
      <p className="text-[13px] leading-relaxed text-muted">
        Apple only lets an app read your contacts with an app-specific
        password, not your regular one.{" "}
        <a
          href={APP_PASSWORD_URL}
          target="_blank"
          rel="noreferrer"
          className="text-white underline underline-offset-2"
        >
          Make one at account.apple.com
        </a>{" "}
        under Sign-In and Security, then paste it here. It is used for this
        import and never saved.
      </p>
      <label className="block space-y-1.5">
        <span className={labelClass}>Apple ID email</span>
        <input
          type="email"
          required
          autoComplete="username"
          value={appleId}
          onChange={(event) => setAppleId(event.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block space-y-1.5">
        <span className={labelClass}>App-specific password</span>
        <input
          type="password"
          required
          autoComplete="off"
          placeholder="xxxx-xxxx-xxxx-xxxx"
          value={appPassword}
          onChange={(event) => setAppPassword(event.target.value)}
          className={inputClass}
        />
      </label>
      {errorLine}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className={sheetActionClasses}
        >
          Cancel
        </button>
        <button type="submit" disabled={busy} className={sheetPrimaryClasses}>
          {busy ? "Finding your contacts..." : "Find my contacts"}
        </button>
      </div>
    </form>
  );
}
