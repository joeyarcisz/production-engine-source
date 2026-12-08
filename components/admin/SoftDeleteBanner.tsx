"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

type Kind = "contact" | "opportunity";

interface Props {
  kind: Kind;
  id: string;
  deletedAt: string;
}

const ENDPOINTS: Record<Kind, string> = {
  contact: "/api/people/contacts",
  opportunity: "/api/people/opportunities",
};

const LABELS: Record<Kind, string> = {
  contact: "Contact",
  opportunity: "Deal",
};

function formatDeletedAt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function SoftDeleteBanner({ kind, id, deletedAt }: Props) {
  const router = useRouter();
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRestore() {
    setRestoring(true);
    setError(null);
    try {
      const res = await fetch(`${ENDPOINTS[kind]}/${id}/restore`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            `The ${kind} could not be restored. Try again.`,
          ),
        );
      }
      router.refresh();
    } catch (e) {
      setError(
        displayErrorMessage(e, `The ${kind} could not be restored. Try again.`),
      );
      setRestoring(false);
    }
  }

  return (
    <div className="border border-red-500/40 bg-red-500/10 rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-xs uppercase tracking-widest text-red-300 font-[family-name:var(--font-heading)]">
          {LABELS[kind]} deleted
        </p>
        <p className="text-xs text-chrome mt-1">
          This {kind} was soft-deleted on {formatDeletedAt(deletedAt)}.
          It&rsquo;s hidden from active lists but all data is preserved. Restore
          to return it to active use.
        </p>
        {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
      </div>
      <button
        onClick={handleRestore}
        disabled={restoring}
        className="shrink-0 text-[10px] uppercase tracking-widest bg-red-500/20 text-red-200 hover:bg-red-500/30 px-4 py-2 rounded font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {restoring ? "Restoring..." : "Restore"}
      </button>
    </div>
  );
}
