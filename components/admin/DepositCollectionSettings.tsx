"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * Connecting the account a client's deposit lands in.
 *
 * The card states what the money does, because that is the question an owner
 * actually has and getting it wrong is expensive: the charge is created on
 * THEIR Stripe account, the money reaches THEIR bank, and Production Engine
 * takes nothing from it. Everything else here is Stripe's own status,
 * reported rather than paraphrased.
 *
 * "Connected" is never shown as a synonym for "can be paid". Stripe finishes
 * onboarding and then verifies in the background, so the card reads the
 * `state` the server computed from `charges_enabled` (lib/billing/
 * connect-status.ts) rather than from whether a row exists. An owner who is
 * told they can take deposits, and cannot, finds out from a client.
 */

type ConnectState =
  | "not_connected"
  | "onboarding_incomplete"
  | "pending_verification"
  | "restricted"
  | "ready";

interface ConnectView {
  connected: boolean;
  stripeAccountId: string | null;
  state: ConnectState;
  ready: boolean;
  payoutsReady: boolean;
  summary: string;
  nextStep: string | null;
  statusSyncedAt: string | null;
}

const BADGE: Record<ConnectState, { label: string; className: string }> = {
  ready: {
    label: "Collecting",
    className: "text-green-400 bg-green-400/10 border-green-400/30",
  },
  pending_verification: {
    label: "Verifying",
    className: "text-amber-300 bg-amber-300/10 border-amber-300/30",
  },
  onboarding_incomplete: {
    label: "Unfinished",
    className: "text-amber-300 bg-amber-300/10 border-amber-300/30",
  },
  restricted: {
    label: "Paused by Stripe",
    className: "text-red-400 bg-red-400/10 border-red-400/30",
  },
  not_connected: {
    label: "Not connected",
    className: "text-muted bg-white/5 border-card-border",
  },
};

const PRIMARY_BUTTON =
  "bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]";
const QUIET_BUTTON =
  "border border-card-border px-4 py-3 text-xs uppercase tracking-widest text-foreground hover:border-muted transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]";

export default function DepositCollectionSettings({
  initial,
}: {
  initial: ConnectView;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [view, setView] = useState<ConnectView>(initial);
  const [busy, setBusy] = useState<"idle" | "starting" | "refreshing" | "disconnecting">("idle");
  const [message, setMessage] = useState<string | null>(null);

  /* No effect pulls Stripe when the owner lands back from onboarding. The
     page does it server-side on ?stripe_connect=return, which keeps the live
     read out of the render path and off the cascading-render road that a
     setState-in-effect puts you on. This button is the manual path. */
  async function refresh() {
    setBusy("refreshing");
    setMessage(null);
    try {
      const response = await fetch("/api/admin/integrations/stripe-connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh" }),
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "Stripe could not be reached."),
        );
      }
      setView((await response.json()) as ConnectView);
      router.refresh();
    } catch (error) {
      setMessage(displayErrorMessage(error, "Stripe could not be reached."));
    } finally {
      setBusy("idle");
    }
  }

  async function startOnboarding() {
    setBusy("starting");
    setMessage(null);
    try {
      const response = await fetch("/api/admin/integrations/stripe-connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(
            response,
            "Stripe onboarding could not be started.",
          ),
        );
      }
      const { url } = (await response.json()) as { url: string };
      window.location.href = url;
    } catch (error) {
      setMessage(displayErrorMessage(error, "Stripe onboarding could not be started."));
      setBusy("idle");
    }
  }

  async function disconnect() {
    const ok = await confirm({
      title: "Disconnect Stripe?",
      message:
        "Clients will no longer be able to pay deposits online, and any pay links already sent stop working. " +
        "Your Stripe account and its history are untouched, and you can reconnect at any time.",
      confirmLabel: "Disconnect",
      destructive: true,
    });
    if (!ok) return;
    setBusy("disconnecting");
    setMessage(null);
    try {
      const response = await fetch("/api/admin/integrations/stripe-connect", {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "Stripe could not be reached."),
        );
      }
      setView((await response.json()) as ConnectView);
      router.refresh();
    } catch (error) {
      setMessage(displayErrorMessage(error, "Stripe could not be reached."));
    } finally {
      setBusy("idle");
    }
  }

  const badge = BADGE[view.state];

  return (
    <div className="bg-black/40 border border-card-border px-4 py-4 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-foreground">{view.summary}</p>
          {view.nextStep ? (
            <p className="text-xs text-muted">{view.nextStep}</p>
          ) : null}
        </div>
        <span
          className={`shrink-0 text-[10px] uppercase tracking-widest px-2.5 py-1 rounded-sm border ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>

      {view.stripeAccountId ? (
        <p className="text-[10px] uppercase tracking-widest text-muted/70">
          Stripe account {view.stripeAccountId}
        </p>
      ) : (
        <p className="text-xs text-muted">
          Deposits are charged on your own Stripe account and paid out to your
          bank. Production Engine never holds the money and takes no cut of it.
        </p>
      )}

      {message ? (
        <p className="text-xs text-red-400" role="alert">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {view.state === "ready" ? null : (
          <button
            type="button"
            onClick={startOnboarding}
            disabled={busy !== "idle"}
            className={PRIMARY_BUTTON}
          >
            {busy === "starting"
              ? "Opening Stripe..."
              : view.connected
                ? "Finish Stripe setup"
                : "Connect Stripe"}
          </button>
        )}
        {view.connected ? (
          <>
            <button
              type="button"
              onClick={refresh}
              disabled={busy !== "idle"}
              className={QUIET_BUTTON}
            >
              {busy === "refreshing" ? "Checking..." : "Check status"}
            </button>
            <button
              type="button"
              onClick={disconnect}
              disabled={busy !== "idle"}
              className="text-red-400 hover:text-red-300 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 px-4 py-3"
            >
              {busy === "disconnecting" ? "Disconnecting..." : "Disconnect"}
            </button>
          </>
        ) : null}
      </div>
      {ConfirmDialogEl}
    </div>
  );
}
