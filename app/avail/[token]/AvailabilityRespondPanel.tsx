"use client";

/**
 * The three taps. One POST to the public answer endpoint, then the panel
 * switches to the answered state in place: no navigation, no second page.
 *
 * The optional note is offered up front rather than behind a disclosure,
 * because "yes but only the 10th" and "no, I'm on another show" are the two
 * answers a producer most needs and the two a plain yes/no throws away.
 *
 * One primary action (available). Tentative and not-available sit as quieter
 * text so the page does not compete with itself.
 */
import { useState } from "react";

type Answer = "available" | "tentative" | "unavailable";

const PAPER_HI = "#eae3d2";
const LINEN = "#c8bfab";
const ASH = "#8a8170";
const IRON = "#5c5446";
const GRAPHITE = "#2a2722";
const ROSE = "#7e2f2f";

const ANSWER_COPY: Record<Answer, { label: string; confirmation: string }> = {
  available: {
    label: "I'm available",
    confirmation: "You're on hold for these dates.",
  },
  tentative: {
    label: "Tentative",
    confirmation: "Marked tentative. We'll follow up.",
  },
  unavailable: {
    label: "Not available",
    confirmation: "Thanks for the fast answer.",
  },
};

function isAnswer(value: string): value is Answer {
  return value === "available" || value === "tentative" || value === "unavailable";
}

export default function AvailabilityRespondPanel({
  token,
  initialResponse,
  initialNote,
  hasDates,
}: {
  token: string;
  initialResponse: string;
  initialNote: string | null;
  hasDates: boolean;
}) {
  const [answer, setAnswer] = useState<Answer | null>(
    isAnswer(initialResponse) ? initialResponse : null,
  );
  const [note, setNote] = useState(initialNote ?? "");
  const [saving, setSaving] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function respond(next: Answer) {
    setSaving(next);
    setError(null);
    try {
      const res = await fetch(`/api/avail/public/${token}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ response: next, note: note.trim() || null }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setAnswer(next);
    } catch {
      setError("That did not save. Check your connection and try again.");
    } finally {
      setSaving(null);
    }
  }

  if (answer) {
    return (
      <section className="mt-8 border-t pt-6" style={{ borderColor: LINEN }}>
        <p className="text-sm" style={{ color: GRAPHITE }}>
          {ANSWER_COPY[answer].confirmation}
        </p>

        {answer === "available" && hasDates ? (
          <a
            href={`/api/avail/public/${token}/calendar`}
            className="mt-4 inline-block px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.16em]"
            style={{ background: GRAPHITE, color: PAPER_HI }}
          >
            Add the hold to your calendar
          </a>
        ) : null}

        <button
          type="button"
          onClick={() => setAnswer(null)}
          className="mt-4 block text-[11px] uppercase tracking-[0.16em]"
          style={{ color: ASH }}
        >
          Change my answer
        </button>
      </section>
    );
  }

  return (
    <section className="mt-8 border-t pt-6" style={{ borderColor: LINEN }}>
      <label
        htmlFor="avail-note"
        className="block text-[10px] font-semibold uppercase tracking-[0.2em]"
        style={{ color: ASH }}
      >
        Anything we should know? (optional)
      </label>
      <textarea
        id="avail-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={500}
        placeholder="e.g. free the 9th and 10th, out on the 11th"
        className="mt-2 w-full px-3 py-2 text-sm outline-none"
        style={{
          background: PAPER_HI,
          border: `1px solid ${LINEN}`,
          color: GRAPHITE,
        }}
      />

      <button
        type="button"
        onClick={() => respond("available")}
        disabled={saving !== null}
        className="mt-5 w-full px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] disabled:opacity-50"
        style={{ background: GRAPHITE, color: PAPER_HI }}
      >
        {saving === "available" ? "Saving..." : ANSWER_COPY.available.label}
      </button>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        {(["tentative", "unavailable"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => respond(option)}
            disabled={saving !== null}
            className="text-[11px] uppercase tracking-[0.16em] disabled:opacity-50"
            style={{ color: IRON }}
          >
            {saving === option ? "Saving..." : ANSWER_COPY[option].label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mt-3 text-sm" style={{ color: ROSE }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
