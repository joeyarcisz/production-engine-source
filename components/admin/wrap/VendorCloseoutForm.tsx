"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { dollarsToCents } from "@/lib/money";

interface Props {
  vendorCommitmentId: string;
  vendorName: string;
}

export default function VendorCloseoutForm({
  vendorCommitmentId,
  vendorName,
}: Props) {
  const router = useRouter();
  // Both inputs hold DOLLARS as typed; converted to integer cents once, on
  // submit. VendorCloseout.finalInvoiceCents / .expectedVsActualCents are
  // cents columns.
  const [finalInvoiceDollars, setFinalInvoiceAmount] = useState("");
  const [expectedVsActualDollars, setExpectedVsActual] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    let finalAmount: number | undefined;
    if (finalInvoiceDollars.trim() !== "") {
      try {
        finalAmount = dollarsToCents(finalInvoiceDollars.trim());
      } catch {
        setError("Final invoice amount must be a dollar amount");
        setFormStatus("error");
        return;
      }
      if (finalAmount < 0) {
        setError("Final invoice amount must be a non-negative dollar amount");
        setFormStatus("error");
        return;
      }
    }

    let variance: number | undefined;
    if (expectedVsActualDollars.trim() !== "") {
      try {
        variance = dollarsToCents(expectedVsActualDollars.trim());
      } catch {
        setError("Expected vs actual must be a dollar amount");
        setFormStatus("error");
        return;
      }
    }

    const res = await fetch("/api/wrap/vendor-closeouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vendorCommitmentId,
        finalInvoiceCents: finalAmount,
        expectedVsActualCents: variance,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not open vendor closeout");
      setFormStatus("error");
      return;
    }

    setFinalInvoiceAmount("");
    setExpectedVsActual("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-muted">
          Vendor
        </p>
        <p className="mt-1 font-[family-name:var(--font-heading)] text-sm text-steel uppercase tracking-widest">
          {vendorName}
        </p>
      </div>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Final invoice amount ($)
          </span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={finalInvoiceDollars}
            onChange={(e) => setFinalInvoiceAmount(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="12000"
          />
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Expected vs actual ($)
          </span>
          <input aria-label="-500 for under, 500 for over"
            type="number"
            step="0.01"
            value={expectedVsActualDollars}
            onChange={(e) => setExpectedVsActual(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="-500 for under, 500 for over"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Opening..." : "Open closeout"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
