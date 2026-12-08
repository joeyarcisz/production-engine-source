"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type ScopeRow = { id: number; description: string };
type CostRow = { id: number; label: string; low: string; high: string };
let nextRow = 0;
const rowId = () => ++nextRow;

export default function ChangeOrderWizard({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  // Dollars the client pays for this order. This is the number approved
  // revenue and the change-order invoice read (ChangeOrder.clientPriceDeltaCents);
  // the cost exposure rows below are the producer's own range, not the price.
  const [clientPrice, setClientPrice] = useState("");
  const [scopeChanges, setScopeChanges] = useState<ScopeRow[]>([
    { id: rowId(), description: "" },
  ]);
  const [costExposures, setCostExposures] = useState<CostRow[]>([
    { id: rowId(), label: "", low: "", high: "" },
  ]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    const response = await fetch("/api/change-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        title,
        summary: summary || undefined,
        clientPriceDeltaCents: clientPrice.trim()
          ? Math.round(Number(clientPrice) * 100)
          : undefined,
        scopeChanges: scopeChanges
          .filter((row) => row.description.trim())
          .map((row) => ({ description: row.description, delta: {} })),
        costExposures: costExposures
          .filter((row) => row.label.trim() && row.low && row.high)
          .map((row) => ({
            label: row.label,
            lowCents: Math.round(Number(row.low) * 100),
            highCents: Math.round(Number(row.high) * 100),
          })),
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not create change order");
      setSending(false);
      return;
    }
    const order = (await response.json()) as { id: string };
    router.push(
      `/app/production/projects/${projectId}/change-orders/${order.id}`,
    );
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-6">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Title
        </span>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        />
      </label>
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Summary
        </span>
        <textarea
          aria-label="What is changing and why"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          rows={3}
          placeholder="What is changing and why"
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Client price
        </span>
        <input
          type="number"
          step="0.01"
          value={clientPrice}
          onChange={(event) => setClientPrice(event.target.value)}
          placeholder="What the client pays for this change, in dollars"
          aria-label="Client price in dollars"
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
        />
        <span className="mt-1 block text-xs text-muted">
          Once approved, this amount is added to the project value and can be
          billed from the change order. Leave it blank for a no-charge change.
        </span>
      </label>

      <section className="rounded-md border border-card-border bg-card p-4">
        <header className="mb-3 flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Scope changes
          </h2>
          <button
            type="button"
            onClick={() =>
              setScopeChanges((rows) => [
                ...rows,
                { id: rowId(), description: "" },
              ])
            }
            className="rounded border border-card-border px-2 py-1 text-[10px] uppercase tracking-widest text-steel"
          >
            Add
          </button>
        </header>
        <ul className="space-y-2">
          {scopeChanges.map((row) => (
            <li key={row.id} className="flex gap-2">
              <input
                value={row.description}
                onChange={(event) =>
                  setScopeChanges((rows) =>
                    rows.map((item) =>
                      item.id === row.id
                        ? { ...item, description: event.target.value }
                        : item,
                    ),
                  )
                }
                placeholder="What is added, removed, or revised"
                className="flex-1 rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
              />
              <button
                type="button"
                onClick={() =>
                  setScopeChanges((rows) =>
                    rows.filter((item) => item.id !== row.id),
                  )
                }
                className="rounded border border-card-border px-2 text-[10px] uppercase tracking-widest text-muted"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-md border border-card-border bg-card p-4">
        <header className="mb-3 flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Cost exposure
          </h2>
          <button
            type="button"
            onClick={() =>
              setCostExposures((rows) => [
                ...rows,
                { id: rowId(), label: "", low: "", high: "" },
              ])
            }
            className="rounded border border-card-border px-2 py-1 text-[10px] uppercase tracking-widest text-steel"
          >
            Add
          </button>
        </header>
        <ul className="space-y-2">
          {costExposures.map((row) => (
            <li key={row.id} className="flex gap-2">
              {(["label", "low", "high"] as const).map((field) => (
                <input
                  key={field}
                  type={field === "label" ? "text" : "number"}
                  step={field === "label" ? undefined : "0.01"}
                  min={field === "label" ? undefined : "0"}
                  value={row[field]}
                  onChange={(event) =>
                    setCostExposures((rows) =>
                      rows.map((item) =>
                        item.id === row.id
                          ? { ...item, [field]: event.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder={
                    field === "label"
                      ? "Label"
                      : field === "low"
                        ? "Low $"
                        : "High $"
                  }
                  className={`${field === "label" ? "flex-1" : "w-24"} rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel`}
                />
              ))}
              <button
                type="button"
                onClick={() =>
                  setCostExposures((rows) =>
                    rows.filter((item) => item.id !== row.id),
                  )
                }
                className="rounded border border-card-border px-2 text-[10px] uppercase tracking-widest text-muted"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>

      <button
        type="submit"
        disabled={sending}
        className="rounded bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black"
      >
        {sending ? "Creating..." : "Create change order"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
