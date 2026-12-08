"use client";

import { useState } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";

export interface PlanChangeOption {
  key: "SOLO" | "STUDIO" | "PRODUCTION" | "AGENCY";
  name: string;
  includedSeats: number;
  /** False for the sold plan (unlimited seats) and Free: no add-on seats to buy. */
  sellsExtraSeats: boolean;
}

export interface PlanChangeControlProps {
  currentPlan: PlanChangeOption["key"];
  options: PlanChangeOption[];
  /** Members plus open invites, as Checkout and the server count them. */
  usedSeats: number;
}

/** The add-on seats a plan needs for this team, or null when the plan cannot hold it. */
function seatsFor(option: PlanChangeOption, usedSeats: number): number | null {
  if (!option.sellsExtraSeats) return usedSeats > option.includedSeats ? null : 0;
  return Math.max(0, usedSeats - option.includedSeats);
}

function seatPhrase(count: number): string {
  return count === 0 ? "no add-on seats" : `${count} add-on seat${count === 1 ? "" : "s"}`;
}

/**
 * Plan changes for a subscription with add-on seats, which the Stripe portal
 * refuses to change. The server (lib/billing/plan-change.ts) recounts the seats
 * and the live jobs and has the last word; this only previews them.
 */
export default function PlanChangeControl(props: PlanChangeControlProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [selected, setSelected] = useState<PlanChangeOption["key"]>(props.currentPlan);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const option = props.options.find((candidate) => candidate.key === selected);
  const seats = option ? seatsFor(option, props.usedSeats) : null;

  async function changePlan() {
    if (!option || seats === null) return;
    const approved = await confirm({
      title: "Change plan",
      message: `Move this workspace to ${option.name} with ${seatPhrase(seats)}? The difference for the rest of this billing period is charged or credited now.`,
      confirmLabel: "Change plan",
    });
    if (!approved) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/stripe/plan-change", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ planTierKey: option.key }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error || "The plan could not be changed.");
      window.location.reload();
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "The plan could not be changed.");
      setPending(false);
    }
  }

  return (
    <div className="mt-5 border-t border-card-border pt-5">
      <p className="text-[10px] font-semibold uppercase text-muted">Change plan</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <select
          value={selected}
          onChange={(event) => setSelected(event.target.value as PlanChangeOption["key"])}
          disabled={pending}
          aria-label="Plan"
          className="border border-card-border bg-card px-3 py-2 text-xs font-semibold uppercase text-steel"
        >
          {props.options.map((candidate) => (
            <option key={candidate.key} value={candidate.key}>
              {candidate.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={changePlan}
          disabled={pending || seats === null}
          className="border border-steel px-4 py-2 text-xs font-semibold uppercase text-steel hover:bg-steel hover:text-black disabled:opacity-60"
        >
          {pending ? "Changing plan" : "Change plan"}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        {option && seats !== null
          ? `${option.name} with ${seatPhrase(seats)} for ${props.usedSeats} user${props.usedSeats === 1 ? "" : "s"}, counting open invites.`
          : option
            ? `${option.name} is for ${option.includedSeats} user. Remove members or invites first.`
            : null}
      </p>
      {error ? <p className="mt-2 text-sm text-red-300" role="alert">{error}</p> : null}
      {ConfirmDialogEl}
    </div>
  );
}
