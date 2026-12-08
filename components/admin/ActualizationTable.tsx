"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS, parseMoneyOr } from "@/lib/money-input";

// Entry amounts arrive as DOLLARS (the actualization route divides cents by
// 100). Format to the cent so $1,234.56 does not render as "$1,234.5".
function money(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}

interface Entry {
  id: string;
  department: string;
  label: string;
  estimateAmount: number;
  actualAmount: number;
  variance: number;
  status: string;
  reconciledAt: string | null;
  varianceNote: unknown;
}

// entry.status is a plain string column (not a Prisma enum); only "open" and
// "reconciled" are ever written, so anything else falls back to itself.
const STATUS_LABELS: Record<string, string> = {
  open: "Open",
  reconciled: "Reconciled",
};

export default function ActualizationTable({ entries, onActed }: { entries: Entry[]; onActed?: () => void }) {
  return (
    <div className="border border-card-border rounded-md bg-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-chrome border-b border-card-border">
            <th scope="col" className="py-2 px-4">Department</th>
            <th scope="col">Label</th>
            <th scope="col">Estimate</th>
            <th scope="col">Actual</th>
            <th scope="col">Variance</th>
            <th scope="col">Status</th>
            <th scope="col" className="pr-4">Action</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <ActualizationRow key={e.id} entry={e} onActed={onActed} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActualizationRow({ entry, onActed }: { entry: Entry; onActed?: () => void }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [actual, setActual] = useState(entry.actualAmount);
  const [whatMoved, setWhatMoved] = useState("");
  const [whyMoved, setWhyMoved] = useState("");
  const [avoidable, setAvoidable] = useState(false);
  const [approved, setApproved] = useState(false);
  const [impact, setImpact] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setStatus("sending");
    setError(null);
    const varianceNote = {
      whatMoved,
      whyMoved,
      avoidable,
      approved,
      ...(impact ? { scheduleOrDeliverableImpact: impact } : {}),
    };
    const res = await fetch(`/api/finance/actualization/${entry.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actualAmount: actual,
        varianceNote,
        status: "reconciled",
      }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not save");
      setStatus("error");
      return;
    }
    setStatus("idle");
    setExpanded(false);
    if (onActed) onActed();
    else router.refresh();
  }

  return (
    <>
      <tr className="border-b border-card-border hover:bg-white/5">
        <td className="py-2 px-4 text-steel">{entry.department}</td>
        <td>{entry.label}</td>
        <td className="text-chrome">{money(entry.estimateAmount)}</td>
        <td>
          {entry.status === "reconciled" ? (
            <span className="text-chrome">{money(entry.actualAmount)}</span>
          ) : (
            <input
              {...MONEY_INPUT_PROPS}
              value={actual}
              onChange={(ev) => setActual(parseMoneyOr(ev.target.value))}
              className="w-28 bg-transparent border border-card-border rounded px-2 py-1 text-steel text-xs"
            />
          )}
        </td>
        <td className={entry.variance < 0 ? "text-green-300" : entry.variance > 0 ? "text-red-300" : "text-chrome"}>
          {money(entry.variance)}
        </td>
        <td>
          <span
            className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded ${
              entry.status === "reconciled" ? "bg-steel text-black" : "bg-card-border text-chrome"
            }`}
          >
            {STATUS_LABELS[entry.status] ?? entry.status}
          </span>
        </td>
        <td className="pr-4">
          {entry.status === "open" && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-[10px] uppercase tracking-widest text-steel border border-card-border rounded px-2 py-1"
            >
              {expanded ? "Close" : "Reconcile"}
            </button>
          )}
        </td>
      </tr>
      {expanded && entry.status === "open" && (
        <tr className="border-b border-card-border bg-card/50">
          <td colSpan={7} className="px-4 py-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
              <label className="block">
                <span className="text-[10px] uppercase tracking-widest text-muted">What moved</span>
                <input
                  type="text"
                  value={whatMoved}
                  onChange={(ev) => setWhatMoved(ev.target.value)}
                  className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
                />
              </label>
              <label className="block">
                <span className="text-[10px] uppercase tracking-widest text-muted">Why moved</span>
                <input
                  type="text"
                  value={whyMoved}
                  onChange={(ev) => setWhyMoved(ev.target.value)}
                  className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
                />
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={avoidable}
                  onChange={(ev) => setAvoidable(ev.target.checked)}
                  className="accent-steel"
                />
                <span className="text-[10px] uppercase tracking-widest text-muted">Avoidable</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(ev) => setApproved(ev.target.checked)}
                  className="accent-steel"
                />
                <span className="text-[10px] uppercase tracking-widest text-muted">Approved</span>
              </label>
              <label className="block md:col-span-2">
                <span className="text-[10px] uppercase tracking-widest text-muted">Schedule or deliverable impact (optional)</span>
                <input
                  type="text"
                  value={impact}
                  onChange={(ev) => setImpact(ev.target.value)}
                  className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
                />
              </label>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                onClick={save}
                disabled={status === "sending" || !whatMoved || !whyMoved}
                className="px-3 py-1.5 bg-steel text-black rounded text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]"
              >
                {status === "sending" ? "Saving..." : "Reconcile"}
              </button>
              {error && <span className="text-xs text-red-400">{error}</span>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
