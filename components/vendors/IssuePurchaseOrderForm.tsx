"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { dollarsToCents, MoneyError } from "@/lib/money";
import {
  CreatePanel,
  FormError,
  FIELD_CONTROL,
  FIELD_LABEL,
  PRIMARY_BUTTON,
} from "@/components/vendors/CreatePanel";

export type UncoveredCommitment = {
  id: string;
  vendorName: string;
  projectName: string;
  description: string;
  /** Agreed rate in dollars, already divided from integer cents by the page. */
  rateDollars: number | null;
};

/**
 * Issues a purchase order from the purchase-orders page itself.
 *
 * A PO is genuinely downstream: POST /api/purchase-orders requires a
 * commitmentId, because a PO is the spend authorization for a booking that
 * already exists. So this form picks an existing booking rather than
 * inventing one. When no booking is waiting for coverage the page shows an
 * UpstreamNotice pointing at the commitments page instead, which carries its
 * own create form.
 */
export default function IssuePurchaseOrderForm({
  commitments,
  defaultOpen = false,
}: {
  commitments: UncoveredCommitment[];
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [commitmentId, setCommitmentId] = useState(commitments[0]?.id ?? "");
  const [amount, setAmount] = useState(
    commitments[0]?.rateDollars != null ? String(commitments[0].rateDollars) : "",
  );
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = commitments.find((commitment) => commitment.id === commitmentId) ?? null;

  function pickCommitment(id: string) {
    setCommitmentId(id);
    const next = commitments.find((commitment) => commitment.id === id);
    setAmount(next?.rateDollars != null ? String(next.rateDollars) : "");
  }

  async function submit(event: React.FormEvent, close: () => void) {
    event.preventDefault();
    setError(null);

    let amountCents: number;
    try {
      amountCents = dollarsToCents(amount);
    } catch (parseError) {
      setError(
        parseError instanceof MoneyError
          ? "Enter the authorized amount as a dollar amount, for example 4200 or 4200.50."
          : "Enter the authorized amount as a dollar amount.",
      );
      return;
    }
    if (amountCents <= 0) {
      setError("A purchase order has to authorize more than $0.");
      return;
    }

    setSaving(true);
    const response = await fetch("/api/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commitmentId,
        amountCents,
        notes: notes.trim() || undefined,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "The purchase order was not issued. Nothing was authorized.");
      setSaving(false);
      return;
    }
    setSaving(false);
    setNotes("");
    close();
    router.refresh();
  }

  return (
    <CreatePanel
      trigger="Issue a purchase order"
      title="Issue a purchase order"
      hint="Caps what you owe a vendor on a booking you already made. Any invoice above this number is flagged instead of quietly paid."
      defaultOpen={defaultOpen}
    >
      {(close) => (
        <form onSubmit={(event) => submit(event, close)} className="space-y-4">
          <label className="block">
            <span className={FIELD_LABEL}>Booking to authorize</span>
            <select
              required
              value={commitmentId}
              onChange={(event) => pickCommitment(event.target.value)}
              className={FIELD_CONTROL}
            >
              {commitments.map((commitment) => (
                <option key={commitment.id} value={commitment.id}>
                  {commitment.vendorName} / {commitment.projectName} / {commitment.description}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className={FIELD_LABEL}>Authorized amount ($)</span>
              <input
                {...MONEY_INPUT_PROPS}
                min="0"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
            <label className="block">
              <span className={FIELD_LABEL}>Notes (optional)</span>
              <input
                type="text"
                maxLength={2000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
          </div>

          <p className="text-xs leading-relaxed text-muted">
            {selected?.rateDollars != null
              ? `Prefilled from the agreed rate on this booking. Change it if you are authorizing a different number.`
              : `This booking has no agreed rate yet, so enter the cap you are willing to authorize.`}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
              {saving ? "Issuing PO..." : "Issue PO"}
            </button>
            <p className="text-xs leading-relaxed text-muted">
              Issuing a PO gets it a number and moves the booking from committed to authorized spend.
            </p>
          </div>
          <FormError message={error} />
        </form>
      )}
    </CreatePanel>
  );
}
