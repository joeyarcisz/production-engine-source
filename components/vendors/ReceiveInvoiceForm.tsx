"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseMoney, parseMoneyToCents } from "@/lib/money-input";
import {
  DateInput,
  ErrorLine,
  Field,
  MoneyInput,
  SubmitButton,
  TextArea,
  TextInput,
  fieldInputClass,
  formatMoney,
} from "./ProcurementKit";

export type BudgetLineOption = {
  id: string;
  category: string;
  description: string;
};

/**
 * Logs a vendor invoice against a PO.
 *
 * POST /api/vendor-invoices locks the PO row, writes the invoice and its
 * pending payment status, then rolls the PO to partially_invoiced or
 * fully_invoiced from the summed total. It refuses a cancelled or already
 * fully invoiced PO, so this form is only rendered for a PO that can still
 * take one.
 *
 * `remaining` arrives in DOLLARS, matching `formatMoney`. The route wants
 * `amountCents` and full ISO datetimes, so the two date inputs are widened from
 * the `YYYY-MM-DD` a `<input type="date">` yields; sending the bare day string
 * fails the route's `z.string().datetime()` and reads as a broken form.
 *
 * The over-cap warning here is advisory. The server does NOT reject an invoice
 * that exceeds the PO amount, and it should not: the invoice arrived, and
 * pretending otherwise hides the overage. The producer sees the number and
 * decides.
 */
export default function ReceiveInvoiceForm({
  purchaseOrderId,
  budgetLines,
  remaining,
}: {
  purchaseOrderId: string;
  budgetLines: BudgetLineOption[];
  remaining: number;
}) {
  const router = useRouter();
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [budgetLineItemId, setBudgetLineItemId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = parseMoney(amount);
  const valid = parsed !== null && parsed > 0 && invoiceNumber.trim() !== "" && invoiceDate !== "";
  const overCap = parsed !== null && parsed > remaining;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setPending(true);
    setError(null);

    // `<input type="date">` yields YYYY-MM-DD; the route's schema wants a full
    // ISO datetime. Parsing the day string gives UTC midnight of that day,
    // which is the calendar day the producer picked.
    const asDateTime = (day: string) => new Date(`${day}T00:00:00.000Z`).toISOString();

    const res = await fetch("/api/vendor-invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        purchaseOrderId,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate: asDateTime(invoiceDate),
        dueDate: dueDate ? asDateTime(dueDate) : undefined,
        amountCents: parseMoneyToCents(amount),
        notes: notes.trim() || undefined,
        budgetLineItemId: budgetLineItemId || null,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log the invoice");
      setPending(false);
      return;
    }

    setInvoiceNumber("");
    setAmount("");
    setDueDate("");
    setNotes("");
    setPending(false);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Invoice number">
          <TextInput value={invoiceNumber} onChange={setInvoiceNumber} required />
        </Field>
        <Field label="Amount">
          <MoneyInput value={amount} onChange={setAmount} min="0.01" required />
        </Field>
        <Field label="Invoice date">
          <DateInput value={invoiceDate} onChange={setInvoiceDate} required />
        </Field>
        <Field label="Due date">
          <DateInput value={dueDate} onChange={setDueDate} />
        </Field>
      </div>
      <Field label="Budget line">
        <select
          value={budgetLineItemId}
          onChange={(e) => setBudgetLineItemId(e.target.value)}
          className={fieldInputClass}
        >
          <option value="">Not coded</option>
          {budgetLines.map((line) => (
            <option key={line.id} value={line.id}>
              {line.category} / {line.description}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Notes">
        <TextArea value={notes} onChange={setNotes} rows={2} />
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton
          pending={pending}
          idleLabel="Log invoice"
          pendingLabel="Logging..."
          disabled={!valid}
        />
        {overCap && (
          <span className="text-xs text-amber-300">
            {formatMoney(parsed)} is more than the {formatMoney(remaining)} left on this PO.
          </span>
        )}
        <ErrorLine message={error} />
      </div>
    </form>
  );
}
