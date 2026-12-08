"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import RequestW9Button from "@/components/admin/RequestW9Button";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import {
  STARTWORK_STEPS,
  type StartworkStep,
} from "@/lib/pre-pro/startwork-steps";

/**
 * One crew member's startwork paperwork, as four things you can tick.
 *
 * The packet is created lazily. A producer should not have to press "open a
 * packet" before recording that a W-9 arrived, so the first tick POSTs to
 * /api/pre-pro/startwork (an upsert on tenant+project+crew) and then PATCHes
 * the step. Every tick after that is a single PATCH.
 */
export default function StartworkRosterRow({
  projectId,
  crewMemberId,
  name,
  personId = null,
  packetId,
  steps,
}: {
  projectId: string;
  crewMemberId: string;
  name: string;
  personId?: string | null;
  packetId: string | null;
  steps: Record<StartworkStep, boolean>;
}) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [busy, setBusy] = useState<StartworkStep | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(step: StartworkStep, next: boolean) {
    setBusy(step);
    setError(null);
    try {
      let id = packetId;
      if (!id) {
        const created = await fetch("/api/pre-pro/startwork", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ projectId, crewMemberId }),
        });
        if (!created.ok) throw new Error("Could not open the start paperwork");
        id = ((await created.json()) as { id: string }).id;
      }

      const response = await fetch(`/api/pre-pro/startwork/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ [step]: next }),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? `Could not update ${name}'s paperwork`);
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Could not update ${name}'s paperwork`,
      );
    } finally {
      setBusy(null);
    }
  }

  const done = STARTWORK_STEPS.filter(({ key }) => steps[key]).length;

  return (
    <div className="rounded-md border border-card-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
          {name}
        </h3>
        <span
          className={`text-[10px] uppercase tracking-widest ${
            done === STARTWORK_STEPS.length ? "text-steel" : "text-[#8a6228]"
          }`}
        >
          {done} of {STARTWORK_STEPS.length} on file
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-4">
        {STARTWORK_STEPS.map(({ key, label }) => (
          <label
            key={key}
            className="flex items-center gap-2 text-xs text-chrome"
          >
            <input
              type="checkbox"
              checked={steps[key]}
              disabled={closed || busy !== null}
              onChange={(event) => toggle(key, event.target.checked)}
              className="h-3.5 w-3.5 accent-[#8a9ba8]"
            />
            <span className={steps[key] ? "text-steel" : "text-muted"}>
              {label}
            </span>
          </label>
        ))}
        {!closed && !steps.w9Received && personId ? (
          <RequestW9Button personId={personId} />
        ) : null}
      </div>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
    </div>
  );
}
