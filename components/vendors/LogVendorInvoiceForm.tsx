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
  dateInputToIso,
} from "@/components/vendors/CreatePanel";

export type InvoiceablePurchaseOrder = {
  id: string;
  number: string;
  vendorName: string;
  projectName: string;
  /** Authorized amount in dollars, already divided from integer cents. */
  authorizedDollars: number;
  /** Authorized minus already-invoiced, in dollars. Can be zero. */
  remainingDollars: number;
};

/**
 * The producer-facing create path for POST /api/vendor-invoices, which had no
 * UI caller at all before this component existed.
 *
 * A vendor invoice is downstream of a purchase order: the API requires a
 * purchaseOrderId, because an invoice with no authorization behind it is the
 * exact thing the PO cap exists to catch. So this form picks an open PO.
 * When no PO is open the page shows an UpstreamNotice pointing at the
 * purchase-orders page, which carries its own create form.
 */
export default function LogVendorInvoiceForm({
  purchaseOrders,
  todayIso,
  defaultOpen = false,
}: {
  purchaseOrders: InvoiceablePurchaseOrder[];
  /**
   * Today in the tenant's wall-clock zone, resolved by the server component.
   * Computing it here would read the browser's zone, and `toISOString()` on
   * the server would read UTC, which is tomorrow after early evening.
   */
  todayIso: string;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [purchaseOrderId, setPurchaseOrderId] = useState(purchaseOrders[0]?.id ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayIso);
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState(
    purchaseOrders[0] ? String(purchaseOrders[0].remainingDollars) : "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = purchaseOrders.find((order) => order.id === purchaseOrderId) ?? null;

  function pickOrder(id: string) {
    setPurchaseOrderId(id);
    const next = purchaseOrders.find((order) => order.id === id);
    setAmount(next ? String(next.remainingDollars) : "");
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
          ? "Enter the invoiced amount as a dollar amount, for example 4200 or 4200.50."
          : "Enter the invoiced amount as a dollar amount.",
      );
      return;
    }
    if (amountCents <= 0) {
      setError("An invoice has to be for more than $0.");
      return;
    }
    const isoInvoiceDate = dateInputToIso(invoiceDate);
    if (!isoInvoiceDate) {
      setError("Enter the date on the vendor's invoice.");
      return;
    }

    setSaving(true);
    const response = await fetch("/api/vendor-invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        purchaseOrderId,
        invoiceNumber,
        invoiceDate: isoInvoiceDate,
        dueDate: dueDate ? dateInputToIso(dueDate) : null,
        amountCents,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "The invoice was not saved. Nothing was recorded.");
      setSaving(false);
      return;
    }
    setSaving(false);
    setInvoiceNumber("");
    setDueDate("");
    close();
    router.refresh();
  }

  const overCap = selected != null && Number(amount) > selected.remainingDollars;

  return (
    <CreatePanel
      trigger="Log an invoice"
      title="Log a vendor invoice"
      hint="Records an invoice a vendor sent you against the purchase order that authorized it. Logging it does not pay it."
      defaultOpen={defaultOpen}
    >
      {(close) => (
        <form onSubmit={(event) => submit(event, close)} className="space-y-4">
          <label className="block">
            <span className={FIELD_LABEL}>Purchase order it bills against</span>
            <select
              required
              value={purchaseOrderId}
              onChange={(event) => pickOrder(event.target.value)}
              className={FIELD_CONTROL}
            >
              {purchaseOrders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.number} / {order.vendorName} / {order.projectName}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className={FIELD_LABEL}>Vendor invoice number</span>
              <input
                type="text"
                required
                value={invoiceNumber}
                onChange={(event) => setInvoiceNumber(event.target.value)}
                placeholder="INV-2041"
                className={FIELD_CONTROL}
              />
            </label>
            <label className="block">
              <span className={FIELD_LABEL}>Invoiced amount ($)</span>
              <input
                {...MONEY_INPUT_PROPS}
                min="0"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className={FIELD_LABEL}>Invoice date</span>
              <input
                type="date"
                required
                value={invoiceDate}
                onChange={(event) => setInvoiceDate(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
            <label className="block">
              <span className={FIELD_LABEL}>Due date (optional)</span>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
          </div>

          {selected && (
            <p className={`text-xs leading-relaxed ${overCap ? "text-amber-300" : "text-muted"}`}>
              {overCap
                ? `${selected.number} has $${selected.remainingDollars.toLocaleString()} left of its $${selected.authorizedDollars.toLocaleString()} cap. This invoice goes over it and will be flagged for review.`
                : `${selected.number} has $${selected.remainingDollars.toLocaleString()} left of its $${selected.authorizedDollars.toLocaleString()} cap. Prefilled with the remainder.`}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
              {saving ? "Saving invoice..." : "Save invoice"}
            </button>
            <p className="text-xs leading-relaxed text-muted">
              Saved unpaid. Payment stays a separate decision.
            </p>
          </div>
          <FormError message={error} />
        </form>
      )}
    </CreatePanel>
  );
}
