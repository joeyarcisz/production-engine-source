"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

interface OneResult {
  sent: string[];
  failed: string[];
  alreadyRequested: string[];
  alreadyOnFile: string[];
  notFound: string[];
}

/**
 * "Request a W-9" for a crew member with no contact record. The route links
 * them to a contact (by email or phone, or a new one) before sending, so this
 * row gets the same request, email and reminders as everyone else.
 */
export default function RequestOneW9({ year, targetKey }: { year: number; targetKey: string }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  async function send() {
    setSending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/finance/1099/w9-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, only: targetKey }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not send the W-9 request"));
      const result = (await res.json()) as OneResult;
      if (result.sent.length > 0) setMessage({ text: "W-9 request sent.", tone: "ok" });
      else if (result.alreadyOnFile.length > 0) setMessage({ text: "Their W-9 was already on file. Marked it.", tone: "ok" });
      else if (result.alreadyRequested.length > 0) setMessage({ text: "Already asked. Not emailed again.", tone: "ok" });
      else if (result.notFound.length > 0) setMessage({ text: "This crew member is no longer on file.", tone: "error" });
      else setMessage({ text: "The email didn't go out. Try again.", tone: "error" });
      router.refresh();
    } catch (err) {
      setMessage({ text: displayErrorMessage(err, "Could not send the W-9 request"), tone: "error" });
    } finally {
      setSending(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      <button
        type="button"
        onClick={send}
        disabled={sending}
        className="inline-flex min-h-11 items-center text-xs uppercase tracking-widest text-steel underline disabled:opacity-50"
      >
        {sending ? "Sending…" : "Request a W-9"}
      </button>
      {message ? (
        <span role="status" className={`text-xs ${message.tone === "ok" ? "text-muted" : "text-red-300"}`}>
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
