"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";

export default function FundingStatusPanel({
  projectId,
  initial,
}: {
  projectId: string;
  initial: {
    poNumber: string;
    poCoveragePercent: number;
    depositReceived: boolean;
    depositAmount: number | null;
    retentionPercent: number;
    notes: string;
  };
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setError(null);
    const res = await fetch(`/api/funding/${projectId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        poNumber: form.poNumber || null,
        poCoveragePercent: form.poCoveragePercent,
        depositReceived: form.depositReceived,
        depositAmount: form.depositAmount,
        retentionPercent: form.retentionPercent,
        notes: form.notes || null,
      }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not save");
      setStatus("error");
      return;
    }
    setStatus("saved");
    router.refresh();
  }

  return (
    <form onSubmit={save} className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">PO number</span>
        <input
          type="text"
          value={form.poNumber}
          onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">PO covers</span>
        <input
          type="number"
          min={0}
          max={100}
          value={form.poCoveragePercent}
          onChange={(e) =>
            setForm({ ...form, poCoveragePercent: parseInt(e.target.value || "0", 10) })
          }
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <label className="flex items-center gap-2 md:col-span-2">
        <input
          type="checkbox"
          checked={form.depositReceived}
          onChange={(e) => setForm({ ...form, depositReceived: e.target.checked })}
          className="accent-steel"
        />
        <span className="text-[10px] uppercase tracking-widest text-muted">Deposit received</span>
      </label>
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Deposit amount ($)</span>
        <input
          {...MONEY_INPUT_PROPS}
          min={0}
          value={form.depositAmount ?? ""}
          onChange={(e) =>
            setForm({
              ...form,
              // Dollars. The route rounds to depositAmountCents, so parseInt
              // here turned $1,250.75 into $1,250.00 with no warning.
              depositAmount: e.target.value === "" ? null : parseMoney(e.target.value),
            })
          }
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Holdback %</span>
        <input
          type="number"
          min={0}
          max={100}
          value={form.retentionPercent}
          onChange={(e) =>
            setForm({ ...form, retentionPercent: parseInt(e.target.value || "0", 10) })
          }
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <label className="block md:col-span-2">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>
      <div className="md:col-span-2 flex items-center gap-4">
        <button
          type="submit"
          disabled={status === "saving"}
          className="px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest"
        >
          {status === "saving" ? "Saving..." : "Save"}
        </button>
        {status === "saved" && <span className="text-xs text-muted">Saved</span>}
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    </form>
  );
}
