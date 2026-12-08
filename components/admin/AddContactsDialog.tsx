"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import DialogShell from "@/components/admin/DialogShell";
import CrewFormLinkActions from "@/components/admin/CrewFormLinkActions";
import AddPersonForm from "@/app/app/people/AddPersonForm";
import AppleContactsImport from "@/components/admin/AppleContactsImport";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * The one door for getting people into Contacts.
 *
 * /app/people used to offer this in four places: a dark onboarding banner
 * (Google + file), an "Add contact" button, a second file import button, and
 * two crew-form buttons. Every route now lives here, one row per place a
 * producer's contacts already are, and the list page keeps a single
 * "Add contacts" button.
 *
 * Both import routes return the same summary shape, so one result panel
 * serves Google sync (/api/admin/contacts/sync) and file upload
 * (/api/admin/contacts/upload). The whole sheet is a drop target: a file
 * dropped anywhere on it imports, whichever row the producer was reading.
 */

export interface GoogleContactsConnection {
  connected: boolean;
  /** OAuth start route, used when `connected` is false. */
  oauthStartUrl: string;
}

interface ImportSummary {
  source: string;
  fetched: number;
  created: number;
  filled: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

type Busy = "google" | "file" | null;

const FILE_ACCEPT = ".vcf,.csv,text/vcard,text/x-vcard,text/csv";
const IMPORT_FAILED = "The import did not complete. Try again.";

function sourceLabel(format: string | undefined): string {
  if (format === "vcard") return "vCard file";
  if (format === "google_csv") return "Google CSV";
  if (format === "outlook_csv") return "Outlook CSV";
  return "file";
}

export default function AddContactsDialog({
  open,
  onClose,
  google,
  crewFormSlug,
}: {
  open: boolean;
  onClose: () => void;
  google: GoogleContactsConnection;
  crewFormSlug: string;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [dragging, setDragging] = useState(false);
  const [typing, setTyping] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apple, setApple] = useState(false);

  function close() {
    if (busy) return;
    setTyping(false);
    setApple(false);
    setSummary(null);
    setError(null);
    onClose();
  }

  async function syncGoogle() {
    setBusy("google");
    setError(null);
    try {
      const res = await fetch("/api/admin/contacts/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google_people" }),
      });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, IMPORT_FAILED));
      }
      const data = (await res.json()) as Partial<ImportSummary>;
      setSummary({
        source: "Google Contacts",
        fetched: data.fetched ?? 0,
        created: data.created ?? 0,
        filled: data.filled ?? 0,
        unchanged: data.unchanged ?? 0,
        skipped: data.skipped ?? 0,
        failed: data.failed ?? 0,
      });
      router.refresh();
    } catch (e) {
      setError(displayErrorMessage(e, IMPORT_FAILED));
    } finally {
      setBusy(null);
    }
  }

  async function importFiles(files: File[]) {
    if (files.length === 0 || busy) return;
    setBusy("file");
    setError(null);
    const total: ImportSummary = {
      source: "file",
      fetched: 0,
      created: 0,
      filled: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
    };
    let imported = 0;
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/admin/contacts/upload", {
          method: "POST",
          body: form,
        });
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, IMPORT_FAILED));
        }
        const data = (await res.json()) as Partial<ImportSummary> & {
          format?: string;
        };
        total.source = files.length === 1 ? sourceLabel(data.format) : "files";
        total.fetched += data.fetched ?? 0;
        total.created += data.created ?? 0;
        total.filled += data.filled ?? 0;
        total.unchanged += data.unchanged ?? 0;
        total.skipped += data.skipped ?? 0;
        total.failed += data.failed ?? 0;
        imported += 1;
      }
    } catch (e) {
      setError(displayErrorMessage(e, IMPORT_FAILED));
    } finally {
      // A later file failing must not hide what the earlier ones wrote.
      if (imported > 0) {
        setSummary(total);
        router.refresh();
      }
      setBusy(null);
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      void importFiles(files);
      return;
    }
    // Contacts dragged straight out of a contacts app can arrive as vCard
    // text with no file attached.
    const text =
      event.dataTransfer.getData("text/vcard") ||
      event.dataTransfer.getData("text/x-vcard");
    if (text.trimStart().toUpperCase().startsWith("BEGIN:VCARD")) {
      void importFiles([
        new File([text], "contacts.vcf", { type: "text/vcard" }),
      ]);
    }
  }

  const chooseFile = (
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={busy !== null}
      className={sheetActionClasses}
    >
      {busy === "file" ? "Importing..." : "Choose file"}
    </button>
  );

  return (
    <DialogShell
      open={open}
      onClose={close}
      title={
        typing
          ? "Add one contact"
          : apple && !summary
            ? "Import from Apple Contacts"
            : "Add contacts"
      }
      description={
        typing || apple || summary
          ? undefined
          : "Pick where your contacts live now. Duplicates merge, and nothing you typed by hand is overwritten."
      }
      maxWidthClass="max-w-2xl"
      disableBackdropClose={busy !== null}
    >
      {typing ? (
        <AddPersonForm startOpen onClose={() => setTyping(false)} />
      ) : apple && !summary ? (
        <AppleContactsImport
          onCancel={() => setApple(false)}
          onImported={(result, source) => {
            setApple(false);
            setSummary({ ...result, source });
            router.refresh();
          }}
        />
      ) : summary ? (
        <div className="space-y-5">
          <div>
            <p className="font-[family-name:var(--font-heading)] text-4xl font-bold leading-none text-white">
              {summary.fetched.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted">
              contacts read from {summary.source}
            </p>
          </div>
          <dl className="grid grid-cols-3 border-y border-card-border text-sm">
            <SummaryCell label="New" value={summary.created} />
            <SummaryCell label="Merged" value={summary.filled} />
            <SummaryCell label="Already here" value={summary.unchanged} />
          </dl>
          {summary.skipped > 0 || summary.failed > 0 ? (
            <p className="text-xs text-muted">
              {summary.skipped > 0
                ? `${summary.skipped.toLocaleString()} rows could not be read. `
                : ""}
              {summary.failed > 0
                ? `${summary.failed.toLocaleString()} could not be saved.`
                : ""}
            </p>
          ) : null}
          {error ? <ErrorLine message={error} /> : null}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setSummary(null);
                setError(null);
              }}
              className={sheetActionClasses}
            >
              Import more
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
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className="relative"
        >
          {dragging ? (
            <div
              data-dragging="true"
              className="paper-drop-field pointer-events-none absolute -inset-x-3 -inset-y-2 z-10 flex items-center justify-center border border-dashed"
            >
              <span className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest text-white">
                Drop to import
              </span>
            </div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="sr-only"
            aria-label="Contacts file"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void importFiles(files);
            }}
          />
          <ul className="divide-y divide-card-border">
            <SourceRow
              name="Google Contacts"
              detail={
                google.connected
                  ? "Connected. Pull in anything new since the last sync."
                  : "Sign in with Google once and the import starts on its own."
              }
              action={
                google.connected ? (
                  <button
                    type="button"
                    onClick={syncGoogle}
                    disabled={busy !== null}
                    className={sheetPrimaryClasses}
                  >
                    {busy === "google" ? "Syncing..." : "Sync now"}
                  </button>
                ) : (
                  <a
                    href={google.oauthStartUrl}
                    className={sheetPrimaryClasses}
                  >
                    Connect Google
                  </a>
                )
              }
            />
            <SourceRow
              name="Apple Contacts"
              detail="Sign in to iCloud and pull in everyone, or just one of your lists. No files."
              action={
                <button
                  type="button"
                  onClick={() => setApple(true)}
                  disabled={busy !== null}
                  className={sheetPrimaryClasses}
                >
                  Import from iCloud
                </button>
              }
            />
            <SourceRow
              name="Outlook or anything else"
              detail="Export your contacts as a .csv or .vcf file. Drop it anywhere on this sheet, or choose it."
              action={chooseFile}
            />
            <SourceRow
              name="Let crew add themselves"
              detail="Send your crew form. Each person who fills it out lands here for review."
              action={<CrewFormLinkActions crewFormSlug={crewFormSlug} />}
            />
            <SourceRow
              name="Just one person"
              detail="Type a name, email, and phone."
              action={
                <button
                  type="button"
                  onClick={() => setTyping(true)}
                  disabled={busy !== null}
                  className={sheetActionClasses}
                >
                  Type one in
                </button>
              }
            />
          </ul>
          {error ? (
            <div className="pb-3">
              <ErrorLine message={error} />
            </div>
          ) : null}
        </div>
      )}
    </DialogShell>
  );
}

function SummaryCell({ label, value }: { label: string; value: number }) {
  return (
    <div className="py-3">
      <dt className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </dt>
      <dd className="mt-1 text-lg text-white">{value.toLocaleString()}</dd>
    </div>
  );
}

function ErrorLine({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
    >
      {message}
    </p>
  );
}
