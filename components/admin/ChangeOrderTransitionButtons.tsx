"use client";

import type { ChangeOrderStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Action = "submit" | "approve" | "reject";

export default function ChangeOrderTransitionButtons({
  coId,
  status,
}: {
  coId: string;
  status: ChangeOrderStatus;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action) {
    setBusy(action);
    setError(null);
    const response = await fetch(`/api/change-orders/${coId}/${action}`, {
      method: "POST",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? `Could not ${action}`);
      setBusy(null);
      return;
    }
    setBusy(null);
    router.refresh();
  }

  const actions: Action[] =
    status === "draft"
      ? ["submit"]
      : status === "submitted"
        ? ["approve", "reject"]
        : [];
  if (actions.length === 0) return null;

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            onClick={() => run(action)}
            disabled={busy !== null}
            className={
              action === "reject"
                ? "rounded border border-red-500/40 bg-transparent px-3 py-1.5 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-red-300"
                : "rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
            }
          >
            {busy === action
              ? action === "submit"
                ? "Submitting..."
                : `${action[0].toUpperCase()}${action.slice(1)}ing...`
              : `${action[0].toUpperCase()}${action.slice(1)}`}
          </button>
        ))}
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
