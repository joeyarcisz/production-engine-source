"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { dollarsToCents } from "@/lib/money";

interface Props {
  projectId: string;
}

export default function PayrollCloseoutForm({ projectId }: Props) {
  const router = useRouter();
  const [payrollVendorName, setPayrollVendorName] = useState("");
  // Input holds DOLLARS as typed; conversion to integer cents happens once,
  // on submit. PayrollCloseout.totalPaidCents is a cents column.
  const [totalPaidDollars, setTotalPaid] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    let totalPaidCentsInt: number | undefined;
    if (totalPaidDollars.trim() !== "") {
      try {
        totalPaidCentsInt = dollarsToCents(totalPaidDollars.trim());
      } catch {
        setError("Total paid must be a dollar amount");
        setFormStatus("error");
        return;
      }
      if (totalPaidCentsInt < 0) {
        setError("Total paid must be a non-negative dollar amount");
        setFormStatus("error");
        return;
      }
    }

    const res = await fetch("/api/wrap/payroll-closeouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        payrollVendorName: payrollVendorName.trim() || undefined,
        totalPaidCents: totalPaidCentsInt,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setError(
          body.error ?? "Payroll closeout already exists for this project",
        );
      } else {
        setError(body.error ?? "Could not open payroll closeout");
      }
      setFormStatus("error");
      return;
    }

    setPayrollVendorName("");
    setTotalPaid("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Payroll vendor
        </span>
        <input aria-label="Cast and Crew, Entertainment Partners, etc."
          type="text"
          value={payrollVendorName}
          onChange={(e) => setPayrollVendorName(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Cast and Crew, Entertainment Partners, etc."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Total paid ($)
        </span>
        <input
          type="number"
          min={0}
          step="0.01"
          value={totalPaidDollars}
          onChange={(e) => setTotalPaid(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="45000"
        />
      </label>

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
        {formStatus === "sending" ? "Opening..." : "Open payroll closeout"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
