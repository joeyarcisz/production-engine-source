"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

/**
 * Phase 4: inline rationale capture for an engagement with non-zero
 * variance and no recorded rationale. Lives at the bottom of an
 * EngagementRow inside LockedEngagementsSection.
 *
 * Default state: a single small "add rationale" button (per Rule 5,
 * the editor itself is hidden until requested). Click expands a
 * one-row text input + save button. Save POSTs to the rationale
 * route handler and refreshes the route to re-pull the value.
 *
 * No modal, no panel, no new card.
 */
type EngagementType = "booking" | "projectcast" | "dealmemo";

interface Props {
  personId: string;
  engagementType: EngagementType;
  engagementId: string;
}

export default function VarianceRationaleInline({
  personId,
  engagementType,
  engagementId,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest text-chrome hover:text-white underline underline-offset-2 font-[family-name:var(--font-heading)] transition-colors"
      >
        Add rationale
      </button>
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setError("Rationale cannot be empty.");
      return;
    }
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/people/${personId}/engagements/${engagementType}/${engagementId}/rationale`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rationale: trimmed }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The rationale could not be saved. Try again.",
          ),
        );
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The rationale could not be saved. Try again.",
        );
      }
      setStatus("idle");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The rationale could not be saved. Try again."),
      );
    }
  }

  return (
    <form onSubmit={save} className="flex items-center gap-2 w-full">
      <input aria-label="why this rate differs from the usual rate"
        type="text"
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="why this rate differs from the usual rate"
        className="flex-1 min-w-0 bg-black/40 border border-card-border px-2 py-1 text-[12px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
      />
      <button
        type="submit"
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-2.5 py-1 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {status === "sending" ? "Saving..." : "Save"}
      </button>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setValue("");
          setError(null);
        }}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Cancel
      </button>
      {error ? (
        <span className="text-[10px] text-red-300 ml-2">{error}</span>
      ) : null}
    </form>
  );
}
