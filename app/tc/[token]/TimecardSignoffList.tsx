"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatUSD } from "@/lib/money-format";
import { toClockLabel } from "@/lib/time-of-day";

export type SignoffCard = {
  id: string;
  workDate: string;
  callTime: string;
  mealOutTime: string | null;
  mealInTime: string | null;
  wrapTime: string;
  workedTenths: number;
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  totalCents: number;
  approved: boolean;
  signedName: string | null;
  flagNote: string | null;
  hoursKey: string;
};

const hours = (tenths: number) => (tenths / 10).toFixed(1);

function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export default function TimecardSignoffList({ token, cards }: { token: string; cards: SignoffCard[] }) {
  if (cards.length === 0) {
    return <p className="mt-5 text-sm text-muted">No days are logged for you yet. Check back after the shoot.</p>;
  }
  return (
    <ul className="mt-5 space-y-4">
      {cards.map((card) => (
        <SignoffRow key={card.id} token={token} card={card} />
      ))}
    </ul>
  );
}

function SignoffRow({ token, card }: { token: string; card: SignoffCard }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "sign" | "flag">("idle");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: "sign" | "flag") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/tc/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "sign"
            ? { action, timecardId: card.id, seenHours: card.hoursKey, name }
            : { action, timecardId: card.id, seenHours: card.hoursKey, note },
        ),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error ?? "That did not save. Try again.");
        return;
      }
      setMode("idle");
      router.refresh();
    } catch {
      setError("That did not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const meal =
    card.mealOutTime && card.mealInTime
      ? `, meal ${toClockLabel(card.mealOutTime)} to ${toClockLabel(card.mealInTime)}`
      : "";

  return (
    <li className="border border-card-border p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-white">{dayLabel(card.workDate)}</span>
        <span className="text-sm text-white tabular-nums">{formatUSD(card.totalCents / 100)}</span>
      </div>
      <p className="mt-1 text-xs text-muted">
        {toClockLabel(card.callTime)} to {toClockLabel(card.wrapTime)}
        {meal}
      </p>
      <p className="mt-1 text-xs text-chrome tabular-nums">
        {hours(card.workedTenths)} hrs: {hours(card.straightTenths)} straight
        {card.overtimeTenths > 0 ? `, ${hours(card.overtimeTenths)} overtime` : ""}
        {card.doubleTimeTenths > 0 ? `, ${hours(card.doubleTimeTenths)} double time` : ""}
      </p>

      {card.signedName ? (
        <p className="mt-3 text-xs text-emerald-400">Signed by {card.signedName}.</p>
      ) : card.flagNote ? (
        <p className="mt-3 text-xs text-amber-300">You flagged this day: {card.flagNote}</p>
      ) : null}

      {mode === "idle" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {!card.signedName ? (
            <button
              type="button"
              onClick={() => setMode("sign")}
              className="min-h-11 border border-card-border px-4 text-xs uppercase tracking-widest text-white"
            >
              Sign
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setMode("flag")}
            className="min-h-11 border border-card-border px-4 text-xs uppercase tracking-widest text-chrome"
          >
            {card.flagNote ? "Change note" : "Flag a problem"}
          </button>
        </div>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(mode);
          }}
        >
          {mode === "sign" ? (
            <label className="block text-xs text-muted">
              Type your name to sign these hours
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
              />
            </label>
          ) : (
            <label className="block text-xs text-muted">
              What looks wrong?
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                className="mt-1 block w-full border border-card-border bg-black px-3 py-2 text-sm text-white"
              />
            </label>
          )}
          {error ? (
            <p role="alert" className="text-xs text-red-400">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 border border-white px-4 text-xs uppercase tracking-widest text-white disabled:opacity-50"
            >
              {busy ? "Saving" : mode === "sign" ? "Sign" : "Send note"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("idle");
                setError(null);
              }}
              className="min-h-11 px-4 text-xs uppercase tracking-widest text-muted"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
