"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { computeMealPenalty } from "@/lib/meal-penalty";
import { EmptyState } from "@/components/app/EmptyState";

interface MealEvent {
  id: string;
  calledAt: Date | string;
  restartedAt: Date | string | null;
  penaltyUnits: number;
  notes: string | null;
}

interface Props {
  dprId: string;
  initialMeals: MealEvent[];
  callAt: Date | string | null;
  /** True once the report is wrapped. The server refuses the write either way. */
  disabled?: boolean;
}

function formatDateTime(value: Date | string | null): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function DPRMealBreakLog({
  dprId,
  initialMeals,
  callAt,
  disabled = false,
}: Props) {
  const router = useRouter();
  const sorted = [...initialMeals].sort((a, b) => {
    const aT = typeof a.calledAt === "string" ? new Date(a.calledAt).getTime() : a.calledAt.getTime();
    const bT = typeof b.calledAt === "string" ? new Date(b.calledAt).getTime() : b.calledAt.getTime();
    return aT - bT;
  });

  const [calledAt, setCalledAt] = useState("");
  const [restartedAt, setRestartedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  // Live penalty preview based on what's already logged + the new meal
  let projectedUnits = 0;
  if (callAt && calledAt) {
    const callDate = typeof callAt === "string" ? new Date(callAt) : callAt;
    const isFirstMeal = sorted.length === 0;
    const newMealAt = new Date(calledAt);
    if (isFirstMeal) {
      const result = computeMealPenalty({
        callAt: callDate,
        firstMealCalledAt: newMealAt,
      });
      projectedUnits = result.totalUnits;
    } else {
      const firstMealCalledAt =
        typeof sorted[0].calledAt === "string"
          ? new Date(sorted[0].calledAt)
          : sorted[0].calledAt;
      const result = computeMealPenalty({
        callAt: callDate,
        firstMealCalledAt,
        secondMealCalledAt: newMealAt,
      });
      projectedUnits = result.secondMealUnits;
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (!calledAt) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch(`/api/shoot/dprs/${dprId}/meal-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        calledAt: new Date(calledAt).toISOString(),
        restartedAt: restartedAt ? new Date(restartedAt).toISOString() : undefined,
        notes: notes || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log meal");
      setFormStatus("error");
      return;
    }

    setCalledAt("");
    setRestartedAt("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  const nextMealLabel = sorted.length === 0 ? "First meal" : sorted.length === 1 ? "Second meal" : "Walkaway meal";

  return (
    <div className="flex flex-col gap-3">
      {sorted.length === 0 ? (
        <EmptyState
          title="No meals logged yet."
          detail="Log the time each meal was called and the time the crew came back, using the form below. Those two stamps are what the meal penalty is computed from, so a day with no meals logged reads as a day with no penalty owed."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-steel">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-muted text-left">
                <th scope="col" className="pb-2 pr-3 font-normal">Meal</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Called</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Resumed</th>
                <th scope="col" className="pb-2 font-normal">Penalty</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m, idx) => (
                <tr key={m.id} className="border-t border-card-border">
                  <td className="py-2 pr-3 text-chrome">{idx === 0 ? "1st" : idx === 1 ? "2nd" : `${idx + 1}th`}</td>
                  <td className="py-2 pr-3">{formatDateTime(m.calledAt)}</td>
                  <td className="py-2 pr-3 text-chrome">{formatDateTime(m.restartedAt)}</td>
                  <td className="py-2">
                    <span
                      className={`text-[10px] uppercase tracking-widest ${m.penaltyUnits > 0 ? "text-[#8a6228]" : "text-muted"}`}
                    >
                      {m.penaltyUnits} units
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form
        onSubmit={submit}
        className="flex gap-2 items-end flex-wrap border-t border-card-border pt-3"
      >
        <p className="basis-full text-[10px] uppercase tracking-widest text-muted">
          Log {nextMealLabel.toLowerCase()}
        </p>
        <label className="block min-w-[12rem] flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">Called at</span>
          <input
            type="datetime-local"
            value={calledAt}
            onChange={(e) => setCalledAt(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          />
        </label>
        <label className="block min-w-[12rem] flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">Resumed at</span>
          <input
            type="datetime-local"
            value={restartedAt}
            onChange={(e) => setRestartedAt(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          />
        </label>
        <label className="block basis-full">
          <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          />
        </label>
        {callAt && calledAt && (
          <p className="basis-full text-xs text-muted">
            Projected penalty units: <span className={projectedUnits > 0 ? "text-[#8a6228]" : "text-steel"}>{projectedUnits}</span>
          </p>
        )}
        <button
          type="submit"
          disabled={formStatus === "sending" || disabled || !calledAt}
          className="px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
        >
          {formStatus === "sending" ? "Logging..." : "Log meal"}
        </button>
      </form>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
