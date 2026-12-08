"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { readApiError } from "@/lib/safe-error";

interface Props {
  dprId: string;
  alreadyWrapped: boolean;
}

const CONFIRMATION =
  "Wrap this DPR? The DPR becomes a historical record and cannot be edited after wrap.";

const WRAP_FAILED = "The DPR could not be wrapped. Try again.";

/**
 * Shown when the request never came back. The server may have wrapped the
 * report before the connection dropped, so the copy must not tell a producer
 * it did not happen; it offers a status check instead.
 */
const WRAP_UNCONFIRMED =
  "We could not confirm whether this DPR was wrapped. It may already be a " +
  "historical record, so check the report status before wrapping again.";

type WrapResult = { kind: "failed" | "unconfirmed"; message: string };

export default function DPRWrapButton({ dprId, alreadyWrapped }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending">("idle");
  const [wrapResult, setWrapResult] = useState<WrapResult | null>(null);
  const pending = useRef(false);

  async function wrap() {
    // The in-flight flag is a ref, not state. Two presses inside one frame
    // both read the same rendered `status`, so a state guard confirms twice
    // and POSTs twice for an action that cannot be undone.
    if (alreadyWrapped || pending.current) return;
    pending.current = true;

    if (!window.confirm(CONFIRMATION)) {
      pending.current = false;
      return;
    }

    setStatus("sending");
    setWrapResult(null);
    try {
      const res = await fetch(`/api/shoot/dprs/${dprId}/wrap`, {
        method: "POST",
      });
      if (!res.ok) {
        setWrapResult({
          kind: "failed",
          message: await readApiError(res, WRAP_FAILED),
        });
        return;
      }
      router.refresh();
    } catch {
      // The throw carries transport detail ("Failed to fetch"), never the
      // outcome. Report the uncertainty, not the exception.
      setWrapResult({ kind: "unconfirmed", message: WRAP_UNCONFIRMED });
    } finally {
      setStatus("idle");
      pending.current = false;
    }
  }

  if (alreadyWrapped) {
    return (
      <button
        type="button"
        disabled
        className="px-4 py-2 bg-card-border text-chrome rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest opacity-60 cursor-not-allowed"
      >
        DPR wrapped
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={wrap}
        disabled={status === "sending"}
        className="min-h-[44px] px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {status === "sending" ? "Wrapping..." : "Wrap DPR"}
      </button>
      {wrapResult && (
        <p role="alert" className="text-xs text-red-400">
          {wrapResult.message}
        </p>
      )}
      {wrapResult?.kind === "unconfirmed" && (
        <button
          type="button"
          onClick={() => router.refresh()}
          className="min-h-[44px] text-xs text-steel underline underline-offset-4 hover:text-muted"
        >
          Check report status
        </button>
      )}
    </div>
  );
}
