"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { copyText } from "@/lib/clipboard";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

export interface W9RequestSummary {
  id: string;
  token: string;
  status: string;
  recipientEmail: string | null;
  lastEmailSentAt: string | null;
  lastEmailError: string | null;
  uploadedAt: string | null;
  expiresAt: string | null;
  fileName: string | null;
}

function isClosed(status: string | null | undefined) {
  return (
    status === "RECEIVED" || status === "CANCELLED" || status === "EXPIRED"
  );
}

export default function W9RequestAction({
  personId,
  endpoint,
  recipientEmail,
  currentRequest,
}: {
  personId?: string;
  /** Where the request is created. A vendor passes /api/vendors/[id]/w9-request. */
  endpoint?: string;
  recipientEmail: string | null;
  currentRequest: W9RequestSummary | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"email" | "copy" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function createRequest(sendEmail: boolean) {
    const response = await fetch(endpoint ?? `/api/people/${personId}/w9-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        recipientEmail: recipientEmail ?? "",
        sendEmail,
      }),
    });
    if (!response.ok) {
      throw new ApiMessageError(
        await readApiError(
          response,
          "The W-9 request could not be created. Try again.",
        ),
      );
    }
    const data = await response.json();
    return data as {
      url: string;
      sent: boolean;
      acceptedAt: string | null;
      emailId: string | null;
    };
  }

  async function emailRequest() {
    setBusy("email");
    setMessage(null);
    setError(null);
    try {
      const data = await createRequest(true);
      const sentAt = data.acceptedAt
        ? new Date(data.acceptedAt).toLocaleString()
        : new Date().toLocaleString();
      setMessage(
        `W-9 email accepted for ${recipientEmail} at ${sentAt}. The completed file will appear below.`,
      );
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The W-9 request could not be sent. Try again.",
        ),
      );
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    setBusy("copy");
    setMessage(null);
    setError(null);
    try {
      const url =
        currentRequest && !isClosed(currentRequest.status)
          ? `${window.location.origin}/w9/${currentRequest.token}`
          : (await createRequest(false)).url;
      if (!(await copyText(url))) throw new Error("copy failed");
      setMessage("W-9 link copied.");
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The W-9 link could not be copied. Try again.",
        ),
      );
    } finally {
      setBusy(null);
    }
  }

  const emailLabel =
    currentRequest && currentRequest.status === "RECEIVED"
      ? "Request Updated W-9"
      : currentRequest && !isClosed(currentRequest.status)
        ? "Email W-9"
        : "Request W-9";

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={emailRequest}
          disabled={busy !== null || !recipientEmail}
          className="inline-flex items-center justify-center rounded border border-steel/70 px-4 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:bg-steel/10 disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {busy === "email" ? "Sending..." : emailLabel}
        </button>
        <button
          type="button"
          onClick={copyLink}
          disabled={busy !== null}
          className="inline-flex items-center justify-center rounded border border-card-border px-4 py-2 text-[10px] uppercase tracking-widest text-chrome transition-colors hover:border-steel hover:text-steel disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {busy === "copy" ? "Copying..." : "Copy W-9 Link"}
        </button>
      </div>
      {message ? <p className="text-[11px] text-green-300">{message}</p> : null}
      {error ? <p className="text-[11px] text-red-300">{error}</p> : null}
      {!recipientEmail ? (
        <p className="text-[11px] text-muted">
          No email on file. Copy the link instead.
        </p>
      ) : null}
    </div>
  );
}
