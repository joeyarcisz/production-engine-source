"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

interface BulkResult {
  sent: string[];
  failed: string[];
  alreadyRequested: string[];
  alreadyOnFile: string[];
  notFound: string[];
  skipped: { name: string; reason: string }[];
  remaining: number;
}

const BUTTON =
  "inline-flex min-h-11 items-center border border-card-border px-4 text-xs uppercase tracking-widest text-steel hover:text-white disabled:opacity-50";

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * "Request every missing W-9": names everyone who will be emailed, and
 * everyone who can't be, before a single email goes out.
 */
export default function BulkW9Request({
  year,
  recipients,
  skipped,
}: {
  year: number;
  recipients: string[];
  skipped: { name: string; reason: string }[];
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);

  if (recipients.length === 0 && skipped.length === 0 && !result) return null;

  async function send() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/finance/1099/w9-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not send the W-9 requests"));
      setResult((await res.json()) as BulkResult);
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "Could not send the W-9 requests"));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="border border-card-border p-4">
      <h2 className="text-xs uppercase tracking-widest text-white">Missing W-9s</h2>

      {result ? (
        <div className="mt-2 space-y-1 text-sm text-white/80" role="status">
          {result.sent.length > 0 ? (
            <p>
              {plural(result.sent.length, "W-9 request sent", "W-9 requests sent")}. Reminders follow automatically until each one comes back.
            </p>
          ) : null}
          {result.failed.length > 0 ? (
            <p className="text-red-300">
              Not sent: {result.failed.join(", ")}. The email didn&apos;t go out, so they are still missing. Try again, or open their record to copy the upload link and send it directly.
            </p>
          ) : null}
          {result.alreadyRequested.length > 0 ? (
            <p className="text-muted">Already asked, not emailed again: {result.alreadyRequested.join(", ")}.</p>
          ) : null}
          {result.alreadyOnFile.length > 0 ? (
            <p className="text-muted">Already had a W-9 on file, now marked: {result.alreadyOnFile.join(", ")}.</p>
          ) : null}
          {result.notFound.length > 0 ? (
            <p className="text-muted">No longer on file: {result.notFound.join(", ")}.</p>
          ) : null}
          {result.remaining > 0 ? (
            <p className="text-amber-300">{plural(result.remaining, "more payee", "more payees")} to ask. Send again for the rest.</p>
          ) : null}
          {result.failed.length > 0 || result.remaining > 0 ? (
            <button type="button" onClick={() => setResult(null)} className={`mt-2 ${BUTTON}`}>
              Try again
            </button>
          ) : null}
        </div>
      ) : recipients.length > 0 ? (
        confirming ? (
          <div className="mt-2">
            <p className="text-sm text-white">
              Email a W-9 request to {plural(recipients.length, "payee", "payees")}:
            </p>
            <p className="mt-1 text-sm text-white/80">{recipients.join(", ")}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={send} disabled={sending} className={BUTTON}>
                {sending ? "Sending…" : `Send ${plural(recipients.length, "request", "requests")}`}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={sending}
                className="inline-flex min-h-11 items-center px-2 text-xs uppercase tracking-widest text-muted hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2">
            <p className="text-sm text-muted">
              {plural(recipients.length, "payee over the line has", "payees over the line have")} no W-9 and no open request.
            </p>
            <button type="button" onClick={() => setConfirming(true)} className={`mt-3 ${BUTTON}`}>
              Request every missing W-9
            </button>
          </div>
        )
      ) : null}

      {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}

      {skipped.length > 0 ? (
        <div className="mt-3">
          <p className="text-xs uppercase tracking-widest text-amber-300">Can&apos;t be asked yet</p>
          <ul className="mt-1 space-y-1 text-sm text-white/80">
            {skipped.map((skip, index) => (
              <li key={`${skip.name}-${index}`}>
                {skip.name}: {skip.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
