"use client";

/**
 * RM Phase 1: inline "Log touch" affordance.
 *
 * Renders as a single tiny button. Click expands to a one-line form
 * (type select + description input + Save). On success the page revalidates
 * so the new Activity row appears in the timeline below without a reload.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

const TYPE_OPTIONS = [
  { value: "imessage", label: "iMessage" },
  { value: "call", label: "Call" },
  { value: "email_sent", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "note", label: "Note" },
] as const;

export default function LogTouchInline({ personId }: { personId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<string>("note");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
      >
        + Log a check-in
      </button>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!description.trim()) return;
    setStatus("saving");
    setError(null);
    try {
      const res = await fetch(`/api/people/${personId}/touches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, description: description.trim() }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The touch could not be logged. Try again."),
        );
      }
      const json = await res.json();
      if (!json.ok) {
        throw new ApiMessageError(
          typeof json.error === "string" && json.error.trim()
            ? json.error
            : "The touch could not be logged. Try again.",
        );
      }
      setDescription("");
      setOpen(false);
      setStatus("idle");
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The touch could not be logged. Try again."),
      );
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex items-center gap-2 flex-wrap">
      <select
        value={type}
        onChange={(e) => setType(e.target.value)}
        className="bg-black/60 border border-card-border text-steel text-xs px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
      >
        {TYPE_OPTIONS.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <input aria-label="what happened?"
        type="text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="what happened?"
        required
        autoFocus
        className="bg-black/60 border border-card-border text-white text-sm px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel w-64 placeholder:text-muted"
      />
      <button
        type="submit"
        disabled={status === "saving"}
        className="text-[10px] uppercase tracking-widest border border-steel/60 text-steel px-2 py-1 hover:bg-steel/10 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
      >
        {status === "saving" ? "Saving..." : "Save"}
      </button>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setError(null);
          setStatus("idle");
        }}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
      >
        Cancel
      </button>
      {error ? <span className="text-[11px] text-red-400">{error}</span> : null}
    </form>
  );
}
