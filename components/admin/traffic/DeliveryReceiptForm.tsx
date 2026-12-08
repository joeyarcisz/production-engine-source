"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VersionStatus } from "@prisma/client";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  trafficPackageId: string;
  destination: string;
  parentVersionStatus: VersionStatus;
}

export type ConfirmationSource = "email" | "platform_ui" | "api" | "portal_upload";

/**
 * The single label map for delivery confirmation sources. `confirmationSource`
 * is a plain string column, not a Prisma enum, so this also carries the
 * fallback for any other value at the display sites that reuse it.
 */
export const CONFIRMATION_SOURCE_LABELS: Record<ConfirmationSource, string> = {
  email: "Email",
  platform_ui: "Their website",
  api: "Automatic",
  portal_upload: "Portal upload",
};

export default function DeliveryReceiptForm({
  trafficPackageId,
  destination,
  parentVersionStatus,
}: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [confirmationToken, setConfirmationToken] = useState("");
  const [confirmationSource, setConfirmationSource] =
    useState<ConfirmationSource>("email");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  // KB rule: delivery receipts cannot retrodict state. The version must be
  // release-safe before a receipt is recorded.
  if (parentVersionStatus !== "releasesafe" && parentVersionStatus !== "delivered") {
    return (
      <div className="border border-card-border rounded p-4 bg-card">
        <p className="text-sm text-[#8a6228]">
          Version must be Cleared to deliver before recording a delivery
          confirmation.
        </p>
        <p className="mt-1 text-xs text-muted">
          Current version status: {VERSION_STATUS_LABELS[parentVersionStatus]}.
          Advance the version past QC passed to enable this form.
        </p>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmationToken.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/receipts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trafficPackageId,
        destination,
        confirmationToken: confirmationToken.trim(),
        confirmationSource,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not record delivery confirmation");
      setFormStatus("error");
      return;
    }

    setConfirmationToken("");
    setConfirmationSource("email");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-muted">Destination</p>
        <p className="text-sm text-steel">{destination}</p>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Confirmation #</span>
        <input aria-label="Order number, email subject or upload ID"
          type="text"
          value={confirmationToken}
          onChange={(e) => setConfirmationToken(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Order number, email subject or upload ID"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Confirmation source</span>
        <select
          value={confirmationSource}
          onChange={(e) => setConfirmationSource(e.target.value as ConfirmationSource)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        >
          {(Object.keys(CONFIRMATION_SOURCE_LABELS) as ConfirmationSource[]).map((k) => (
            <option key={k} value={k}>
              {CONFIRMATION_SOURCE_LABELS[k]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || !confirmationToken.trim()}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Recording..." : "Record confirmation"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
