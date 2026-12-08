"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * Producer-uploaded contact import button.
 *
 * Renders a single styled button that opens the OS file picker, POSTs the
 * chosen .vcf or .csv to /api/admin/contacts/upload, and shows the result
 * count in a flash chip below. Stays mounted on /app/people regardless of
 * tenant size so producers can keep importing batches after the
 * empty-state wedge collapses (the wedge only renders while
 * tenantPersonCount < 5).
 *
 * Two style variants:
 *   - "primary" (default): same look as the Connect Google button on the
 *     empty-state wedge.
 *   - "outline": muted bordered style for toolbar contexts where it sits
 *     next to other primary actions (the Add-Person row on /app/people).
 *
 * Reuses the unified outcome shape returned by /api/admin/contacts/upload:
 *   { format, fetched, created, filled, unchanged, skipped, failed }
 */

interface UploadOutcome {
  format?: string;
  fetched: number;
  created: number;
  filled: number;
  unchanged: number;
  skipped?: number;
  failed: number;
}

interface ContactUploadButtonProps {
  /** Render style. "primary" is filled-steel; "outline" is bordered/muted. */
  variant?: "primary" | "outline";
  /** Optional refresh callback. Defaults to router.refresh(). */
  onComplete?: () => void;
}

export default function ContactUploadButton({
  variant = "primary",
  onComplete,
}: ContactUploadButtonProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [outcome, setOutcome] = useState<UploadOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so re-selecting the same file fires onChange again.
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setOutcome(null);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/admin/contacts/upload", {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The upload did not complete. Try again."),
        );
      }
      const data = (await res.json()) as UploadOutcome;
      setOutcome(data);
      if (onComplete) onComplete();
      else router.refresh();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The upload did not complete. Try again."),
      );
    } finally {
      setUploading(false);
    }
  }

  const primaryClasses =
    "inline-flex items-center justify-center rounded-md border border-card-border bg-black px-4 py-2 text-sm font-medium text-steel transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50";
  const outlineClasses =
    "inline-flex items-center justify-center rounded-md border border-card-border px-3 py-1.5 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted transition-colors hover:text-steel hover:border-steel disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileInputRef}
          type="file"
          accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv"
          onChange={handleFileChange}
          // sr-only keeps the input in the accessibility tree (so screen
          // readers announce it as a file input) while hiding it visually.
          // Tailwind's `hidden` removes it from a11y entirely.
          className="sr-only"
          aria-label="Import contacts file"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className={variant === "outline" ? outlineClasses : primaryClasses}
        >
          {uploading ? "Uploading…" : "Import .vcf or .csv"}
        </button>
      </div>

      {outcome ? (
        <p className="text-xs text-steel">
          Imported {outcome.fetched.toLocaleString()} contacts from{" "}
          {labelForFormat(outcome.format)}:{" "}
          {outcome.created.toLocaleString()} new,{" "}
          {outcome.filled.toLocaleString()} merged,{" "}
          {outcome.unchanged.toLocaleString()} up to date
          {outcome.skipped && outcome.skipped > 0
            ? `, ${outcome.skipped} skipped`
            : ""}
          {outcome.failed > 0 ? `, ${outcome.failed} failed` : ""}.
        </p>
      ) : null}

      {error ? (
        <p className="text-xs text-red-400">Import failed: {error}</p>
      ) : null}
    </div>
  );
}

function labelForFormat(format: string | undefined): string {
  if (format === "vcard") return "vCard";
  if (format === "google_csv") return "Google CSV";
  if (format === "outlook_csv") return "Outlook CSV";
  return "file";
}
