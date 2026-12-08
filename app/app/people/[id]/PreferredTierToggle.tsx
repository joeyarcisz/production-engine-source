"use client";

/**
 * Producer's "near the top" toggle for a Person card.
 *
 * Three tiers cycled on click: standard -> preferred -> top -> standard.
 * Setting the tier prepends this Person on the contacts list, the
 * production picker, and any future ranked surface that reads
 * Person.preferredTier.
 *
 * Persists via PATCH /api/people/[id] { preferredTier }. Optimistic
 * update locally; router.refresh() after the round-trip so SSR-rendered
 * surfaces (the list, the header subtitle, etc.) re-read the DB.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

type Tier = "standard" | "preferred" | "top";

const NEXT_TIER: Record<Tier, Tier> = {
  standard: "preferred",
  preferred: "top",
  top: "standard",
};

const TIER_LABEL: Record<Tier, string> = {
  standard: "Standard",
  preferred: "Preferred",
  top: "Top pick",
};

export default function PreferredTierToggle({
  personId,
  initialTier,
}: {
  personId: string;
  initialTier: Tier;
}) {
  const router = useRouter();
  const [tier, setTier] = useState<Tier>(initialTier);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function cycle() {
    const next = NEXT_TIER[tier];
    const prev = tier;
    setError(null);
    setTier(next);
    try {
      const res = await fetch(`/api/people/${personId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredTier: next }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The tier could not be updated. Try again."),
        );
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The tier could not be updated. Try again.",
        );
      }
      startTransition(() => router.refresh());
    } catch (err) {
      setTier(prev);
      setError(
        displayErrorMessage(err, "The tier could not be updated. Try again."),
      );
    }
  }

  const nextLabel = TIER_LABEL[NEXT_TIER[tier]];
  const colorClass =
    tier === "top"
      ? "border-amber-400/70 text-amber-300 bg-amber-500/10"
      : tier === "preferred"
        ? "border-steel/60 text-steel"
        : "border-card-border text-muted hover:text-steel";

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={cycle}
        disabled={pending}
        title={`Currently ${TIER_LABEL[tier]} · click to set ${nextLabel}`}
        aria-label={`Preferred tier: ${TIER_LABEL[tier]}. Click to set ${nextLabel}.`}
        className={`person-tier-button--${tier} inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest px-2.5 py-1.5 border rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 ${colorClass}`}
      >
        <span aria-hidden className="text-base leading-none">
          {tier === "standard" ? "☆" : "★"}
        </span>
        {TIER_LABEL[tier]}
      </button>
      {error ? (
        <span className="text-[10px] text-red-300">{error}</span>
      ) : null}
    </div>
  );
}
