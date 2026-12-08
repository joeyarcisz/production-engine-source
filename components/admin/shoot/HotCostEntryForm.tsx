"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { HotCostCategory } from "@prisma/client";
import { MONEY_INPUT_PROPS, roundToCents } from "@/lib/money-input";

interface Props {
  projectId: string;
  dprId?: string;
  /**
   * True once the parent report is wrapped. Never set on the standalone
   * /shoot/hot-costs surface, which logs with no report attached.
   */
  disabled?: boolean;
}

const CATEGORY_LABELS: Record<HotCostCategory, string> = {
  overtime: "Overtime",
  meal_penalty: "Meal penalty",
  extra_day_player: "Extra day player",
  extra_gear: "Extra gear",
  weather_related: "Weather related",
  safety_related: "Safety related",
  creative_add: "Creative add",
  other: "Other",
};

export default function HotCostEntryForm({
  projectId,
  dprId,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [category, setCategory] = useState<HotCostCategory>("other");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [department, setDepartment] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (!label.trim() || !amount) return;
    setError(null);

    // Money seam: quantize to whole cents on the CLIENT first, then let the
    // route multiply. `parseInt` truncated $1,234.56 to $1,234 and the input's
    // own `min=1 step=1` refused to submit it at all, so a producer could not
    // log the cents that were actually spent.
    const parsed = Number.parseFloat(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter an amount greater than zero, for example 1234.56.");
      setFormStatus("error");
      return;
    }
    const amountDollars = roundToCents(parsed);

    setFormStatus("sending");

    const res = await fetch("/api/shoot/hot-costs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        dprId: dprId ?? undefined,
        category,
        label: label.trim(),
        amount: amountDollars,
        department: department.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log hot cost");
      setFormStatus("error");
      return;
    }

    setCategory("other");
    setLabel("");
    setAmount("");
    setDepartment("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Category</span>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as HotCostCategory)}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
        >
          {(Object.keys(CATEGORY_LABELS) as HotCostCategory[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Label</span>
        <input aria-label="OT for grip crew, additional gel order, etc."
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
          placeholder="OT for grip crew, additional gel order, etc."
        />
      </label>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Amount ($)</span>
          <input aria-label="Amount in dollars, for example 1234.56"
            {...MONEY_INPUT_PROPS}
            min={0.01}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
            placeholder="1234.56"
          />
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Department</span>
          <input aria-label="Camera, grip, art, etc."
            type="text"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
            placeholder="Camera, grip, art, etc."
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || disabled}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Logging..." : "Log hot cost"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
