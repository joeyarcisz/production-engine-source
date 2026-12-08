"use client";

import Link from "next/link";
import { useId, useState } from "react";

/**
 * YOUR RATES IN ONE STEP, TYPED BY YOU.
 *
 * The estimator will not price until the workspace picks a rate source, and
 * the rate card page is a full editor a solo producer does not need on day
 * one. Most owner-operators bill two numbers: their own day rate in one role,
 * and a kit fee for the gear they bring. This asks for exactly those and
 * writes them to the rate card the estimator reads.
 *
 * It DRAFTS THE CARD, NOT THE PRICES. The rows (role, section, unit) are
 * chosen here; every amount is one the owner typed. lib/rate-catalog-starter.ts
 * explains why this product never pre-fills a price: a plausible wrong day
 * rate on a client quote costs more than a blank one. The role names come from
 * that same starter list, so these rows and the catalog never grow two names
 * for one job.
 *
 * Nothing floats. It is a form inside the Getting Started card.
 */

/** What a solo producer most often bills as, named as the rate catalog names it. */
export const QUICK_RATE_ROLES = [
  { role: "Director of Photography (DP)", category: "CREW" },
  { role: "Directing", category: "ABOVE_THE_LINE" },
  { role: "Producing", category: "ABOVE_THE_LINE" },
  { role: "Camera Operator", category: "CREW" },
] as const;

/** The kit row. "Camera Package" is the starter's own name for it. */
export const KIT_ROLE = { role: "Camera Package", category: "GEAR" } as const;

/**
 * Dollars as typed, to a number the route accepts, or null when it is not a
 * real price. Commas and a leading $ are forgiven because that is how people
 * type money; zero and negatives are not, because the route refuses them and
 * the refusal should arrive before the click, not after it.
 */
export function parseDollars(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 ? value : null;
}

export function QuickRateSetup({
  homeMarket,
  baselineBusy,
  onUseBaseline,
  onSaved,
}: {
  homeMarket: string | null;
  baselineBusy: boolean;
  onUseBaseline: () => void;
  onSaved: () => Promise<void>;
}) {
  const id = useId();
  const [roleIndex, setRoleIndex] = useState(0);
  const [dayRate, setDayRate] = useState("");
  const [kitRate, setKitRate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two writes, not one transaction. If the day rate lands and the kit fee
  // does not, a retry must send only the kit fee: resending the day rate
  // would meet the card's one-row-per-role rule and fail for a row that is
  // already right.
  const [daySaved, setDaySaved] = useState(false);

  const day = parseDollars(dayRate);
  const kit = kitRate.trim() ? parseDollars(kitRate) : null;
  const kitInvalid = kitRate.trim() !== "" && kit === null;
  const canSave = day !== null && !kitInvalid && !saving;

  async function post(entry: { category: string; role: string; rate: number }) {
    const response = await fetch("/api/rate-cards", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry, unit: "day" }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "Your rate could not be saved. Try again.");
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (day === null || kitInvalid) return;
    setSaving(true);
    setError(null);
    try {
      const { role, category } = QUICK_RATE_ROLES[roleIndex];
      if (!daySaved) {
        await post({ role, category, rate: day });
        setDaySaved(true);
      }
      if (kit !== null) await post({ ...KIT_ROLE, rate: kit });
      await onSaved();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Your rate could not be saved. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  const label =
    "block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted";
  const field =
    "mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none";

  return (
    <form onSubmit={save} className="mt-6 max-w-2xl" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`} className="text-sm text-chrome">
        First, what you charge. The estimator prices from these, and only you
        set them.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <label className={label} htmlFor={`${id}-role`}>
            You bill as
          </label>
          <select
            id={`${id}-role`}
            className={field}
            value={roleIndex}
            onChange={(event) => setRoleIndex(Number(event.target.value))}
            disabled={daySaved}
          >
            {QUICK_RATE_ROLES.map((option, index) => (
              <option key={option.role} value={index}>
                {option.role}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor={`${id}-day`}>
            Your day rate
          </label>
          <input
            id={`${id}-day`}
            className={field}
            inputMode="decimal"
            placeholder="$"
            value={dayRate}
            onChange={(event) => setDayRate(event.target.value)}
            disabled={daySaved}
            aria-invalid={dayRate.trim() !== "" && day === null}
            required
          />
        </div>
        <div>
          <label className={label} htmlFor={`${id}-kit`}>
            Kit fee per day (optional)
          </label>
          <input
            id={`${id}-kit`}
            className={field}
            inputMode="decimal"
            placeholder="$"
            value={kitRate}
            onChange={(event) => setKitRate(event.target.value)}
            aria-invalid={kitInvalid}
          />
        </div>
      </div>
      {dayRate.trim() !== "" && day === null ? (
        <p className="mt-2 text-xs text-chrome" role="alert">
          Enter the day rate as dollars, more than zero.
        </p>
      ) : kitInvalid ? (
        <p className="mt-2 text-xs text-chrome" role="alert">
          Enter the kit fee as dollars, more than zero, or leave it blank.
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 text-xs text-chrome" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSave}
          className="inline-block bg-steel px-6 py-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Saving" : "Save my rates"}
        </button>
        {homeMarket ? (
          <button
            type="button"
            onClick={onUseBaseline}
            disabled={baselineBusy}
            className="text-xs text-muted underline underline-offset-4 hover:text-steel disabled:opacity-50"
          >
            Use {homeMarket} market rates for now
          </button>
        ) : null}
        <Link
          href="/app/estimates/rate-card"
          className="text-xs text-muted underline underline-offset-4 hover:text-steel"
        >
          Set every rate instead
        </Link>
      </div>
    </form>
  );
}
