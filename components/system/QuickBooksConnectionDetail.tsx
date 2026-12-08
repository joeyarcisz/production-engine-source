"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatAdminDate } from "@/lib/dates";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * The QuickBooks facts the Integrations row cannot hold.
 *
 * This is the surviving half of components/admin/QuickBooksSettings.tsx, which
 * rendered on /app/settings behind isPlatformOwner. That gate protected
 * nothing: every route the card called is `requireAdminUser({ adminOnly: true })`,
 * the same gate /app/system/integrations already states in its own footer, so
 * an env allowlist of platform ids was hiding a workspace's own connection from
 * the workspace. #423 is what that cost: Money's "Connect QuickBooks" pointed
 * at the page whose QuickBooks control the customer cannot see.
 *
 * The card also could not finish its own flow. /api/admin/quickbooks/callback
 * redirects to /app/system/integrations on success AND on failure, and has
 * never once pointed at /app/settings, so the `?qb=` flash the card read was
 * unreachable from the page it rendered on. That is the split's real cost:
 * the callback was rewired in 2a04a3f7 and the second panel was left behind.
 *
 * So Connect and Disconnect are NOT here. The row above owns them, and two
 * copies of one button on one page is the split rebuilt at smaller scale. The
 * one exception is the expired-refresh-token notice, which appears only when
 * the row is showing Sync and Disconnect rather than Connect, so there is
 * never a second connect control on screen.
 */
interface QuickBooksConnectionDetailProps {
  connection: {
    connected: boolean;
    /** Set when Intuit refused the connection's authorization and PE dropped it. */
    disconnectReason: string | null;
    companyName: string | null;
    realmId: string | null;
    accessTokenExpiresAt: string | null;
    refreshTokenExpiresAt: string | null;
  } | null;
  /** False when Production Engine has no Intuit app to send the customer to. */
  available: boolean;
  /** Fixed copy for a failed OAuth callback, mapped server-side. */
  callbackError?: string | null;
}

function isRefreshTokenValid(refreshTokenExpiresAt: string | null): boolean {
  if (!refreshTokenExpiresAt) return false;
  return new Date(refreshTokenExpiresAt) > new Date();
}

export default function QuickBooksConnectionDetail({
  connection,
  available,
  callbackError = null,
}: QuickBooksConnectionDetailProps) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "connecting" | "refreshing">(
    "idle",
  );
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error">("success");

  /**
   * Ask for an authorize URL and go there. No body: the route reads none, and
   * QuickBooksConnection has no column for a client id or secret. Production
   * Engine is one registered Intuit app that every workspace authorizes, so
   * there is no bring-your-own-app path to configure.
   */
  async function startOAuth(failure: string) {
    setStatus("connecting");
    setMessage("");

    try {
      const res = await fetch("/api/admin/quickbooks/connect", {
        method: "POST",
      });

      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, failure));
      }

      const data = await res.json();
      window.location.href = data.authUrl;
    } catch (err) {
      setMessage(displayErrorMessage(err, failure));
      setMessageType("error");
      setStatus("idle");
    }
  }

  async function handleRefreshToken() {
    setStatus("refreshing");
    setMessage("");

    try {
      const res = await fetch("/api/admin/quickbooks/refresh", {
        method: "POST",
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The token could not be refreshed. Try again."),
        );
      }

      // POST /api/admin/quickbooks/refresh answers {success}, and nothing
      // else. The old card read data.accessTokenExpiresAt off it, a field that
      // route has never returned, so the expiry line it had just refreshed
      // kept showing the old value until someone reloaded the page. Re-render
      // the server component instead; it re-reads the row that actually moved.
      setMessage("Token refreshed.");
      setMessageType("success");
      setStatus("idle");
      router.refresh();
    } catch (err) {
      setMessage(
        displayErrorMessage(err, "The token could not be refreshed. Try again."),
      );
      setMessageType("error");
      setStatus("idle");
    }
  }

  function formatRelativeTime(dateStr: string): string {
    const date = new Date(dateStr);
    const diffMs = date.getTime() - new Date().getTime();

    if (diffMs < 0) return "Expired";

    const diffMinutes = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffDays > 0) return `in ${diffDays} day${diffDays > 1 ? "s" : ""}`;
    if (diffHours > 0) return `in ${diffHours} hour${diffHours > 1 ? "s" : ""}`;
    return `in ${diffMinutes} minute${diffMinutes !== 1 ? "s" : ""}`;
  }

  function formatDate(dateStr: string): string {
    return formatAdminDate(dateStr, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }

  // No inputs, on purpose. Both fields this card used to carry were for
  // credentials the connect route never read.
  const isConnected = connection?.connected === true;
  const needsReconnect =
    !isConnected && Boolean(connection?.disconnectReason) && available;
  const accessExpiry = connection?.accessTokenExpiresAt ?? null;

  return (
    <div className="space-y-4">
      {callbackError && !message && (
        <div
          role="alert"
          className="px-4 py-3 text-sm bg-red-400/10 border border-red-400/30 text-red-400"
        >
          {callbackError}
        </div>
      )}
      {needsReconnect && (
        /* Intuit stopped honoring this workspace's sign-in (the refresh token
           expired or was revoked, or the API kept answering 401), so PE
           dropped the dead tokens. Say that plainly, next to the way back. */
        <div className="p-4 bg-red-400/5 border border-red-400/20">
          <h3 className="text-sm font-semibold text-red-400 mb-2">
            Reconnect QuickBooks
          </h3>
          <p className="text-sm text-red-400 mb-3">
            QuickBooks stopped accepting this workspace&apos;s sign-in, so
            nothing will send to QuickBooks until you connect it again.
            Everything you already sent is still in QuickBooks.
          </p>
          <button
            type="button"
            onClick={() =>
              startOAuth("Reconnection could not be started. Try again.")
            }
            disabled={status !== "idle"}
            className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {status === "connecting" ? "Connecting..." : "Reconnect QuickBooks"}
          </button>
        </div>
      )}
      {message && (
        <div
          className={`px-4 py-3 text-sm ${
            messageType === "success"
              ? "bg-green-400/10 border border-green-400/30 text-green-400"
              : "bg-red-400/10 border border-red-400/30 text-red-400"
          }`}
        >
          {message}
        </div>
      )}

      <div className="rounded-lg border border-card-border bg-card px-4 py-3">
        {isConnected && connection ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-heading text-base text-steel">QuickBooks Online</h2>
              <p className="text-xs text-muted">
                {[
                  connection.companyName,
                  connection.realmId ? `Realm ${connection.realmId}` : null,
                  connection.refreshTokenExpiresAt
                    ? `Sign-in good until ${formatDate(connection.refreshTokenExpiresAt)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" \u00b7 ")}
                {accessExpiry && (
                  <>
                    {" \u00b7 "}
                    {formatRelativeTime(accessExpiry) === "Expired" ? (
                      <span className="text-red-400">Access token expired</span>
                    ) : (
                      <span>Access token expires {formatRelativeTime(accessExpiry)}</span>
                    )}
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={handleRefreshToken}
                disabled={status !== "idle"}
                className="ml-auto rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50"
              >
                {status === "refreshing" ? "Refreshing..." : "Refresh token"}
              </button>
            </div>
            <details className="max-w-2xl">
              <summary className="cursor-pointer text-xs text-steel">How sync works</summary>
              <div className="mt-1 space-y-1 text-xs text-muted">
                {/*
                  This said "Invoices, customers, and payments will sync
                  automatically." Nothing in Production Engine is on a schedule,
                  and payments are never read back from QuickBooks at all: the
                  read sync pulls reports and compares exported invoice totals.
                  A workspace that believed the old sentence would wait for a
                  client payment to appear here on its own, and it never would.
                */}
                <p>
                  An invoice and its customer are created in QuickBooks when you
                  mirror the invoice from its page. Reports, the exported-invoice
                  check and the payment readback run every 15 minutes, and
                  whenever you pull them.
                </p>
                <p>
                  Clients pay the QuickBooks invoice. A payment recorded in
                  QuickBooks is filed here as a receipt on the next read sync,
                  so the invoice reads paid on the Money page and the portal.
                  Crew invoices mirror to QuickBooks as vendor bills when the
                  crew member submits them, and a bill paid in QuickBooks marks
                  the crew invoice paid here the same way.
                </p>
              </div>
            </details>

          {/* Recovery, and the one place a connect action still belongs:
              the row above is showing Sync and Disconnect here, because
              the stored row still says connected, so nothing else on this
              page can re-authorize a dead refresh token. */}
          {!isRefreshTokenValid(connection.refreshTokenExpiresAt) && (
            <div className="mt-2 p-3 bg-red-400/5 border border-red-400/20">
              <p className="text-sm text-red-400 mb-3">
                The refresh token has expired, which QuickBooks does after
                100 days without use. The row above still says Connected
                because the connection is still on file, but nothing will
                export until you authorize Production Engine again. Nothing
                you have already exported is affected.
              </p>
              <button
                type="button"
                onClick={() =>
                  startOAuth("Reconnection could not be started. Try again.")
                }
                disabled={status !== "idle"}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {status === "connecting" ? "Connecting..." : "Reconnect"}
              </button>
            </div>
          )}
          </div>
        ) : (
          /* Not connected. The row above carries the Connect button; what it
             has no room for is what the button is about to do, which is the
             half a producer arriving from Money's "Connect QuickBooks" needs
             before they hand Intuit their sign-in. */
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-heading text-base text-steel">QuickBooks Online</h2>
            {/*
              "track payments" was the same claim the connected copy carried
              until it was corrected: PE never reads a payment back from
              QuickBooks. What the export actually covers is named instead,
              so the reason to connect is the reason that holds up.
            */}
            <p className="text-xs text-muted">
              {available
                ? "Send invoices, clients, and crew bills to QuickBooks. Payments made there show up on the next sync."
                : "QuickBooks is not set up for Production Engine yet. Nothing needed from you."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
