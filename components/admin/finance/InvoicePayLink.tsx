"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { copyText } from "@/lib/clipboard";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * The producer's end of the client pay link: create it, copy it, kill it.
 *
 * Deliberately does not send anything. Producers have their own relationship
 * and their own thread with a client, and a button here that fired an email
 * would be a second, invisible sender competing with the one they are already
 * using. The link is handed over; where it goes is theirs.
 *
 * When Stripe is not connected the panel still appears and says so, with the
 * link generation intact. A control that vanishes teaches nothing; a control
 * that explains what is missing sends the owner to the one page that fixes it.
 */

interface PayLinkState {
  url: string | null;
  expiresAt: string | null;
  revoked: boolean;
}

const QUIET_BUTTON =
  "border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:border-steel transition-colors disabled:opacity-50";

export default function InvoicePayLink({
  projectId,
  invoiceId,
  initial,
  canCollect,
  accountSummary,
}: {
  projectId: string;
  invoiceId: string;
  initial: PayLinkState;
  /** Whether the workspace's Stripe account can actually take a card today. */
  canCollect: boolean;
  accountSummary: string;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [link, setLink] = useState<PayLinkState>(initial);
  const [busy, setBusy] = useState<"idle" | "minting" | "revoking">("idle");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const endpoint = `/api/production/projects/${projectId}/invoices/${invoiceId}/pay-link`;
  const live = Boolean(link.url) && !link.revoked;

  async function mint() {
    setBusy("minting");
    setError(null);
    setCopied(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "The pay link could not be created."),
        );
      }
      const body = (await response.json()) as { url: string; expiresAt: string | null };
      setLink({ url: body.url, expiresAt: body.expiresAt, revoked: false });
      router.refresh();
    } catch (caught) {
      setError(displayErrorMessage(caught, "The pay link could not be created."));
    } finally {
      setBusy("idle");
    }
  }

  async function revoke() {
    const ok = await confirm({
      title: "Stop this pay link?",
      message:
        "Anyone holding the link will no longer be able to pay from it. Payments already made are unaffected. You can issue a new link afterwards.",
      confirmLabel: "Stop link",
      destructive: true,
    });
    if (!ok) return;
    setBusy("revoking");
    setError(null);
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "The pay link could not be stopped."),
        );
      }
      setLink((current) => ({ ...current, revoked: true }));
      router.refresh();
    } catch (caught) {
      setError(displayErrorMessage(caught, "The pay link could not be stopped."));
    } finally {
      setBusy("idle");
    }
  }

  async function copy() {
    if (!link.url) return;
    if (await copyText(link.url)) {
      setCopied(true);
    } else {
      // Clipboard access can be refused outright (permissions, an insecure
      // origin). The input below is selectable, so there is always a manual
      // path; saying nothing would be the only real failure.
      setError("Copy was blocked. Select the link and copy it manually.");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          Client pay link
        </h2>
        {!canCollect ? (
          <span className="text-[10px] uppercase tracking-widest text-amber-300">
            Card payment off
          </span>
        ) : null}
      </div>

      {!canCollect ? (
        <p className="text-xs text-muted">
          {accountSummary}{" "}
          <Link href="/app/settings" className="text-steel underline hover:no-underline">
            Set up client deposits
          </Link>
          .
        </p>
      ) : null}

      {live && link.url ? (
        <>
          <input
            readOnly
            value={link.url}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-xs text-steel"
            aria-label="Client pay link"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={copy} className={QUIET_BUTTON}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              onClick={mint}
              disabled={busy !== "idle"}
              className={QUIET_BUTTON}
            >
              {busy === "minting" ? "Replacing..." : "Replace link"}
            </button>
            <button
              type="button"
              onClick={revoke}
              disabled={busy !== "idle"}
              className="text-red-400 hover:text-red-300 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 px-2 py-1.5"
            >
              {busy === "revoking" ? "Stopping..." : "Stop link"}
            </button>
          </div>
          {link.expiresAt ? (
            <p className="text-[10px] uppercase tracking-widest text-muted/70">
              Expires {new Date(link.expiresAt).toLocaleDateString()}
            </p>
          ) : null}
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            {link.revoked
              ? "The previous link was stopped. Issue a new one to let the client pay online."
              : "Give the client a page where they can pay this invoice by card."}
          </p>
          <button
            type="button"
            onClick={mint}
            disabled={busy !== "idle"}
            className={QUIET_BUTTON}
          >
            {busy === "minting" ? "Creating..." : "Create pay link"}
          </button>
        </div>
      )}

      {error ? (
        <p className="text-xs text-red-400" role="alert">
          {error}
        </p>
      ) : null}
      {ConfirmDialogEl}
    </div>
  );
}
