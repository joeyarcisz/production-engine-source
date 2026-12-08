"use client";

import { useState } from "react";
import FileUpload from "@/components/admin/FileUpload";
import { displayErrorMessage } from "@/lib/safe-error";

/**
 * The receipt-capture control: snap or upload a receipt, read it with AI,
 * and hand the caller a draft to prefill a form with.
 *
 * Pulled out of components/admin/finance/ReimbursablesPanel.tsx so the
 * on-set page (app/app/on-set/page.tsx) and the project Money tab share one
 * upload-and-extract flow instead of two copies of the same fetch call and
 * error handling. The confirm form itself stays with each caller, because
 * the two screens want different fields visible (the on-set page is a
 * phone-first shortcut; the Money tab shows every field at once).
 */

export interface ReceiptDraft {
  vendorName: string | null;
  totalCents: number | null;
  date: string | null;
  description: string | null;
  suggestedBudgetLineItemId: string | null;
}

export default function ReceiptCaptureField({
  projectId,
  onDraft,
  buttonLabel = "Snap or upload a receipt",
  hint = "AI reads the vendor, total, date and a description, and suggests a budget line below. Every field stays editable before you save, and the form still works if AI cannot read the receipt.",
}: {
  projectId: string;
  onDraft: (result: {
    draft: ReceiptDraft | null;
    receiptUrl: string;
    aiExtracted: unknown;
    aiFailed: boolean;
    aiError: string | null;
  }) => void;
  buttonLabel?: string;
  hint?: string;
}) {
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);

  async function handleUpload(blob: { url: string; fileType: string; fileName: string }) {
    setReadError(null);
    setReceiptUrl(blob.url);
    setReading(true);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/receipts/extract`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            url: blob.url,
            fileName: blob.fileName,
            mediaType: blob.fileType || "application/octet-stream",
          }),
        },
      );
      const result = (await response.json().catch(() => ({}))) as {
        draft?: ReceiptDraft;
        aiExtracted?: unknown;
        aiFailed?: boolean;
        aiError?: string;
        error?: string;
      };
      if (!response.ok && !result.draft) {
        throw new Error(result.error ?? "Could not read this receipt.");
      }
      if (result.aiFailed) {
        setReadError(result.aiError ?? "AI could not read this receipt. Fill the fields in by hand.");
      }
      onDraft({
        draft: result.draft ?? null,
        receiptUrl: blob.url,
        aiExtracted: result.aiExtracted ?? null,
        aiFailed: Boolean(result.aiFailed),
        aiError: result.aiError ?? null,
      });
    } catch (err) {
      const message = displayErrorMessage(
        err,
        "AI could not read this receipt. Fill the fields in by hand.",
      );
      setReadError(message);
      // The upload itself landed even when the AI read failed, so the caller
      // still gets the receipt URL and can save the expense by hand.
      onDraft({
        draft: null,
        receiptUrl: blob.url,
        aiExtracted: null,
        aiFailed: true,
        aiError: message,
      });
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="space-y-2">
      <FileUpload
        label={reading ? "Reading receipt..." : buttonLabel}
        accept="image/*,application/pdf"
        capture="environment"
        maxSizeMB={20}
        onUpload={handleUpload}
      />
      {hint && <p className="text-[10px] text-muted">{hint}</p>}
      {readError && (
        <p role="alert" className="text-xs text-red-300">
          {readError}
        </p>
      )}
      {receiptUrl && (
        <a
          href={receiptUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-block text-[10px] uppercase tracking-widest text-muted underline hover:text-steel"
        >
          View uploaded receipt
        </a>
      )}
    </div>
  );
}
