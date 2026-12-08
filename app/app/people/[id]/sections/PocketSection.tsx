"use client";

/**
 * RM Phase 1: relationship notes section.
 *
 * Per-contact personal context: four optional one-line free-text fields a
 * producer uses to keep the relationship warm. This replaces the vague
 * "Pocket" label with an explicit, useful relationship-memory surface.
 *
 * Empty state: a single tiny "Add personal context" affordance (honors
 * No-Dashboard-Theater Rule 1: empty sections collapse to compact strips).
 * Populated state: a compact two-column grid of label + value rows with
 * an "Edit" affordance that swaps the rows for inline inputs.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface PocketFields {
  pocketFamily: string | null;
  pocketInterests: string | null;
  pocketPrefs: string | null;
  pocketHook: string | null;
}

const FIELD_DEFS: {
  key: keyof PocketFields;
  label: string;
  hint: string;
}[] = [
  { key: "pocketFamily", label: "Family", hint: "spouse, kids, pets" },
  { key: "pocketInterests", label: "Interests", hint: "hobbies, teams, topics" },
  { key: "pocketPrefs", label: "Preferences", hint: "dietary, gear, working style" },
  { key: "pocketHook", label: "Connection", hint: "where we met, mutuals, story" },
];

export default function PocketSection({
  personId,
  initial,
}: {
  personId: string;
  initial: PocketFields;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<PocketFields>(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const isPopulated = FIELD_DEFS.some((f) => !!values[f.key]);

  // Collapsed strip when there is nothing to show AND the editor isn't open.
  if (!isPopulated && !open) {
    return (
      <section className="border-t border-card-border pt-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
        >
          + Add relationship notes
        </button>
      </section>
    );
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setError(null);
    try {
      const res = await fetch(`/api/people/${personId}/pocket`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The notes could not be saved. Try again."),
        );
      }
      const json = await res.json();
      if (!json.ok) {
        throw new ApiMessageError(
          typeof json.error === "string" && json.error.trim()
            ? json.error
            : "The notes could not be saved. Try again.",
        );
      }
      setStatus("idle");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The notes could not be saved. Try again."),
      );
    }
  }

  return (
    <section className="border-t border-card-border pt-3 space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Relationship Notes
        </h2>
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
          >
            Edit
          </button>
        ) : null}
      </div>

      {open ? (
        <form onSubmit={onSave} className="space-y-2">
          {FIELD_DEFS.map((f) => (
            <div key={f.key} className="grid grid-cols-[80px_1fr] gap-3 items-baseline">
              <label
                htmlFor={`pocket-${f.key}`}
                className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                {f.label}
              </label>
              <input
                id={`pocket-${f.key}`}
                type="text"
                value={values[f.key] ?? ""}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [f.key]: e.target.value }))
                }
                placeholder={f.hint}
                className="bg-black/60 border border-card-border text-white text-sm px-3 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40"
              />
            </div>
          ))}
          {error ? <p className="text-[11px] text-red-400">{error}</p> : null}
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={status === "saving"}
              className="text-[10px] uppercase tracking-widest border border-steel/60 text-steel px-3 py-1 hover:bg-steel/10 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {status === "saving" ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              onClick={() => {
                setValues(initial);
                setOpen(false);
                setError(null);
                setStatus("idle");
              }}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <dl className="space-y-1">
          {FIELD_DEFS.filter((f) => !!values[f.key]).map((f) => (
            <div key={f.key} className="grid grid-cols-[80px_1fr] gap-3 items-baseline">
              <dt className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                {f.label}
              </dt>
              <dd className="text-sm text-steel">{values[f.key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
