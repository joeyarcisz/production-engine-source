"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


/**
 * Producer distribution worklist on the talent call sheet detail page. The
 * talent-side mirror of CallSheetRecipientStatus. NOT a dashboard: it answers
 * one shoot-eve question, "which talent do I still need to chase," and follows
 * NO-DASHBOARD-THEATER:
 *   - Renders NOTHING until a send exists (no recipients => null).
 *   - The gap leads: bounces first, then unconfirmed; confirmed collapses to a
 *     count; "all confirmed" collapses to one line.
 *   - No stat tiles. Lives on the existing page, no sidebar entry.
 * Polls the recipients endpoint so view/confirm status updates live. Talent are
 * paid performers, so their confirmation is the signal worth chasing hardest.
 *
 * The poll follows the line in lib/failure-honesty.ts: once a good snapshot is
 * on screen a missed refresh stays quiet, but a refresh with nothing to show
 * has not refreshed anything, it has failed to load, and it says so. That case
 * matters here because the component renders NOTHING without recipients, so a
 * failed first load is indistinguishable from "no send has happened yet".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";

type Recipient = {
  id: string;
  name: string;
  role: string;
  call: string;
  phone: string | null;
  url: string;
  failed: boolean;
  emailStatus: string;
  viewed: boolean;
  lastViewedAt: string | null;
  confirmed: boolean;
  confirmedAt: string | null;
};

// Build an sms: deep link that opens the producer's OWN Messages app pre-filled
// with the talent's number + their personalized /tcs confirm link. No SMS
// provider, no carrier registration, no wait: person-to-person from the
// producer's phone. The link still drives all view/confirm tracking.
function smsHref(r: Recipient): string {
  const num = (r.phone ?? "").replace(/[^\d+]/g, "");
  const first = r.name.split(" ")[0] || "there";
  const callPart = r.call ? `Your call is ${r.call}. ` : "";
  const body = `Hi ${first}, ${callPart}view and confirm your call sheet: ${r.url}`;
  return `sms:${num}?&body=${encodeURIComponent(body)}`;
}

function relTime(iso: string | null): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default function TalentCallSheetRecipientStatus({
  talentCallSheetId,
}: {
  talentCallSheetId: string;
}) {
  const [recipients, setRecipients] = useState<Recipient[] | null>(null);
  const [resending, setResending] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Monotonic request id: a poll response that resolves AFTER a newer load()
  // (e.g. the reload a resend fires) is stale and ignored, so a resend's fresh
  // state can't be clobbered by an in-flight poll resolving late.
  const reqId = useRef(0);
  // Whether a good snapshot has ever reached the screen. This is what decides
  // between "a poll missed" and "this never loaded".
  const hasSnapshot = useRef(false);
  const load = useCallback(async () => {
    const myId = ++reqId.current;
    try {
      const res = await fetch(
        `/api/production/talent-callsheets/${talentCallSheetId}/recipients`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Delivery status could not be loaded."),
        );
      }
      const data = await res.json();
      if (myId === reqId.current) {
        setRecipients(Array.isArray(data.recipients) ? data.recipients : []);
        hasSnapshot.current = true;
        setLoadError(null);
      }
    } catch (error) {
      if (hasSnapshot.current) {
        // failure-honesty: silent because a good snapshot is already on screen
        // and this poll repeats every 15s. Nothing shown is now wrong, only
        // slightly old, and a producer mid-shoot does not need a notice each
        // time a background refresh misses.
        return;
      }
      // Nothing has ever loaded, so this is not a missed refresh. Without this
      // the whole panel stays absent, which is what "nothing sent yet" looks
      // like: the producer would read a failed request as "no talent has been
      // sent a call sheet" on the night before a shoot.
      setLoadError(loadFailureMessage(error, "talent delivery status"));
    }
  }, [talentCallSheetId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  // A resend is a send. The producer clicked it, and a row that simply stays
  // put looks the same whether the mail went out or the request never landed.
  async function resend(recipientId?: string) {
    setResending(recipientId ?? "all");
    try {
      const res = await fetch(
        `/api/production/talent-callsheets/${talentCallSheetId}/send`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            recipientId ? { confirm: true, recipientId } : { confirm: true },
          ),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not resend the call sheet. Try again."),
        );
      }
      await load();
    } catch (error) {
      toast.error(
        displayErrorMessage(error, "Could not resend the call sheet. Try again."),
      );
    } finally {
      setResending(null);
    }
  }

  // Never loaded and the request failed: without this the panel is absent,
  // which is exactly what "nothing sent yet" looks like.
  if (!recipients && loadError) {
    return (
      <LoadFailureNotice
        what="talent delivery status"
        detail={loadError}
        retrying={retrying}
        onRetry={() => {
          setRetrying(true);
          void load().finally(() => setRetrying(false));
        }}
      />
    );
  }

  // Nothing sent yet: the component is absent (the Send panel handles that state).
  if (!recipients || recipients.length === 0) return null;

  const failed = recipients.filter((r) => r.failed);
  const notConfirmed = recipients.filter((r) => !r.failed && !r.confirmed);
  const confirmed = recipients.filter((r) => !r.failed && r.confirmed);
  const allIn = failed.length === 0 && notConfirmed.length === 0;

  return (
    <div className="border border-card-border bg-black/40 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-[0.22em] text-steel font-[family-name:var(--font-heading)]">
          Distribution
        </p>
        <button
          type="button"
          onClick={() => resend()}
          disabled={resending !== null}
          className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {resending === "all" ? "Resending…" : "Resend to all"}
        </button>
      </div>

      {allIn ? (
        <p className="text-[#7FBE93] text-sm">
          ✓ All {confirmed.length} confirmed
        </p>
      ) : (
        <>
          {failed.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-red-400 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                ⚠ {failed.length} not delivered
              </p>
              {failed.map((r) => (
                <RecipientRow
                  key={r.id}
                  r={r}
                  tone="failed"
                  onResend={() => resend(r.id)}
                  busy={resending === r.id}
                />
              ))}
            </div>
          )}

          {notConfirmed.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-chrome text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                Not confirmed · {notConfirmed.length} of {recipients.length - failed.length}
              </p>
              {notConfirmed.map((r) => (
                <RecipientRow
                  key={r.id}
                  r={r}
                  tone="pending"
                  onResend={() => resend(r.id)}
                  busy={resending === r.id}
                />
              ))}
            </div>
          )}

          {confirmed.length > 0 && (
            <p className="text-muted text-xs">Confirmed · {confirmed.length}</p>
          )}
        </>
      )}
    </div>
  );
}

function RecipientRow({
  r,
  tone,
  onResend,
  busy,
}: {
  r: Recipient;
  tone: "failed" | "pending";
  onResend: () => void;
  busy: boolean;
}) {
  const status =
    tone === "failed"
      ? r.emailStatus === "complained"
        ? "marked spam"
        : "not delivered"
      : r.viewed
        ? `viewed ${relTime(r.lastViewedAt)}`
        : "sent, not opened";

  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <div className="flex gap-3 min-w-0">
        <span className="text-steel truncate">{r.name}</span>
        <span className="text-muted truncate">{r.role}</span>
        {r.call && <span className="text-chrome shrink-0">{r.call}</span>}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span
          className={
            tone === "failed" ? "text-red-400 text-xs" : "text-muted text-xs"
          }
        >
          {status}
        </span>
        {r.phone && (
          <a
            href={smsHref(r)}
            className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]"
            title="Text this talent their call sheet link from your phone"
          >
            Text
          </a>
        )}
        <button
          type="button"
          onClick={onResend}
          disabled={busy}
          className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {busy ? "…" : "Resend"}
        </button>
      </div>
    </div>
  );
}
