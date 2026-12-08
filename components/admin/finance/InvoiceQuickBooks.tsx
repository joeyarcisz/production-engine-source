"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";

/**
 * The producer's QuickBooks controls for one client invoice.
 *
 * Clients pay the QuickBooks invoice (the portal links it), and a payment made
 * there is read back as a receipt here. Both depend on the invoice existing in
 * QuickBooks first, and until this panel nothing in the product could make
 * that happen: the sync route accepted `client_invoice`, but its only caller
 * was the sync dashboard's Retry, which needs a failed attempt to retry. A
 * producer issuing an invoice had no way to hand the client anything to pay.
 *
 * Twin of the donor's Mirror pill on the document page: one button that
 * creates the accounting invoice and does not email it from QuickBooks. Once
 * mirrored, the same row offers the pay link the client sees and a payment
 * refresh, so the producer does not have to leave the invoice to learn it was
 * paid.
 */

const QUIET_BUTTON =
  "border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:border-steel transition-colors disabled:opacity-50";

export default function InvoiceQuickBooks({
  invoiceId,
  qbInvoiceId,
  qbInvoiceLink,
  qbInvoiceSyncStatus,
}: {
  invoiceId: string;
  qbInvoiceId: string | null;
  qbInvoiceLink: string | null;
  qbInvoiceSyncStatus: string | null;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [busy, setBusy] = useState<"idle" | "mirroring" | "refreshing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function post(entityType: "client_invoice" | "payment_check") {
    const res = await fetch("/api/admin/quickbooks/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ entityType, entityId: invoiceId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: unknown;
      qbId?: unknown;
      changed?: unknown;
      paid?: unknown;
    };
    if (!res.ok || (typeof data.error === "string" && data.error.trim())) {
      throw new ApiMessageError(
        typeof data.error === "string" && data.error.trim()
          ? data.error
          : "The QuickBooks sync did not complete. Try again.",
      );
    }
    return data;
  }

  async function mirror() {
    setError(null);
    setMessage(null);
    const ok = await confirm({
      message:
        "Mirror this invoice to QuickBooks as a customer invoice? This creates the accounting invoice but does not email it from QuickBooks.",
    });
    if (!ok) return;
    setBusy("mirroring");
    try {
      const data = await post("client_invoice");
      setMessage(
        typeof data.qbId === "string"
          ? `QuickBooks invoice ${data.qbId} is linked.`
          : "QuickBooks sync completed.",
      );
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The QuickBooks sync did not complete. Try again."));
    } finally {
      setBusy("idle");
    }
  }

  async function refreshPayment() {
    setError(null);
    setMessage(null);
    setBusy("refreshing");
    try {
      const data = await post("payment_check");
      setMessage(
        data.changed
          ? "A payment recorded in QuickBooks was filed here."
          : data.paid
            ? "QuickBooks shows this invoice paid in full."
            : "No new payment in QuickBooks yet.",
      );
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The payment check did not complete. Try again."));
    } finally {
      setBusy("idle");
    }
  }

  const mirrored = Boolean(qbInvoiceId);

  return (
    <section className="border-t border-card-border pt-4 space-y-2">
      {ConfirmDialogEl}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[10px] uppercase tracking-widest text-muted">QuickBooks</h2>
          <p className="text-sm text-steel">
            {mirrored
              ? `Mirrored as invoice ${qbInvoiceId}.${qbInvoiceSyncStatus === "deleted_in_qb" ? " It was deleted inside QuickBooks; mirror it again or void it here." : " The client pays it there."}`
              : "Not mirrored. Mirror it so the client can pay it in QuickBooks and the payment is read back here."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mirrored ? (
            <>
              <a
                href={`https://app.qbo.intuit.com/app/invoice?txnId=${encodeURIComponent(qbInvoiceId ?? "")}`}
                target="_blank"
                rel="noopener noreferrer"
                className={QUIET_BUTTON}
              >
                Open in QuickBooks
              </a>
              {qbInvoiceLink ? (
                <a
                  href={qbInvoiceLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={QUIET_BUTTON}
                >
                  Client pay link
                </a>
              ) : null}
              <button
                type="button"
                onClick={refreshPayment}
                disabled={busy !== "idle"}
                className={QUIET_BUTTON}
              >
                {busy === "refreshing" ? "Checking..." : "Refresh payment"}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={mirror}
              disabled={busy !== "idle"}
              className={QUIET_BUTTON}
            >
              {busy === "mirroring" ? "Mirroring..." : "Mirror to QuickBooks"}
            </button>
          )}
        </div>
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      {message ? <p className="text-xs text-green-400">{message}</p> : null}
    </section>
  );
}
