"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FundingMilestoneKind } from "@prisma/client";
import { EmptyState } from "@/components/app/EmptyState";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";

type Milestone = {
  id: string;
  kind: FundingMilestoneKind;
  label: string;
  amount: number | null;
  dueDate: string | null;
  triggered: boolean;
  triggeredAt: string | null;
};

const KIND_OPTIONS: FundingMilestoneKind[] = [
  "deposit",
  "mid_flight",
  "delivery",
  "net_30",
  "retainer",
  "other",
];

// Replacing only the first underscore left "net_30" as "net 30" but "other"
// and "deposit" as themselves, lowercase. One map, covering every value.
const KIND_LABELS: Record<FundingMilestoneKind, string> = {
  deposit: "Deposit",
  mid_flight: "Midpoint payment",
  delivery: "On delivery",
  net_30: "Net 30",
  retainer: "Retainer",
  other: "Other",
};

export default function FundingMilestoneList({
  projectId,
  milestones,
  onActed,
}: {
  projectId: string;
  milestones: Milestone[];
  onActed?: () => void;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<FundingMilestoneKind>("deposit");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy("add");
    setError(null);
    const payload: Record<string, unknown> = { kind, label };
    // Dollars. The route rounds to amountCents; parseInt dropped the cents.
    if (amount !== "") payload.amount = parseMoney(amount);
    if (dueDate !== "") payload.dueDate = new Date(dueDate).toISOString();

    const res = await fetch(`/api/funding/${projectId}/milestones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not add milestone");
      setBusy(null);
      return;
    }
    setLabel("");
    setAmount("");
    setDueDate("");
    setBusy(null);
    if (onActed) onActed();
    else router.refresh();
  }

  async function trigger(id: string) {
    setBusy(id);
    setError(null);
    const res = await fetch(`/api/funding/milestones/${id}/trigger`, { method: "POST" });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not mark milestone received");
      setBusy(null);
      return;
    }
    setBusy(null);
    if (onActed) onActed();
    else router.refresh();
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={add}
        className="flex flex-wrap gap-2 items-end border border-card-border rounded-md p-3 bg-card"
      >
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Kind</span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as FundingMilestoneKind)}
            className="mt-1 bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {KIND_OPTIONS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block flex-1 min-w-[12rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Label</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Amount $</span>
          <input
            {...MONEY_INPUT_PROPS}
            min={0}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-1 w-32 bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Due</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="mt-1 bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <button
          type="submit"
          disabled={busy !== null}
          className="px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest"
        >
          Add
        </button>
      </form>

      {milestones.length === 0 ? (
        <EmptyState
          title="No milestones yet."
          detail="A funding milestone is the point a payment becomes due: deposit, midpoint, on delivery, net 30, retainer. Add one with the form above, and it shows here with its amount and due date so you can mark it received once the money actually comes in."
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Kind</th>
                <th scope="col">Label</th>
                <th scope="col">Amount</th>
                <th scope="col">Due</th>
                <th scope="col">Status</th>
                <th scope="col" className="pr-4">Action</th>
              </tr>
            </thead>
            <tbody>
              {milestones.map((m) => (
                <tr key={m.id} className="border-b border-card-border">
                  <td className="py-2 px-4">{KIND_LABELS[m.kind]}</td>
                  <td>{m.label}</td>
                  <td>{m.amount !== null ? formatDollars(m.amount) : ""}</td>
                  <td>{m.dueDate?.slice(0, 10) ?? ""}</td>
                  <td>
                    {m.triggered ? (
                      <span className="text-[10px] uppercase tracking-widest text-steel bg-card-border px-2 py-0.5 rounded">
                        Received {m.triggeredAt?.slice(0, 10)}
                      </span>
                    ) : (
                      <span className="text-[10px] uppercase tracking-widest text-muted">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="pr-4">
                    {!m.triggered && (
                      <button
                        type="button"
                        onClick={() => trigger(m.id)}
                        disabled={busy !== null}
                        className="text-[10px] uppercase tracking-widest px-2 py-1 rounded border border-card-border text-steel hover:bg-white/5"
                      >
                        {busy === m.id ? "Marking received..." : "Mark received"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
