"use client";

import { useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

type Status = "idle" | "sending" | "success" | "error";

export default function PushToQbAction({ personId }: { personId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function execute() {
    setStatus("sending");
    setMessage(null);
    try {
      const response = await fetch(`/api/people/${personId}/push-to-qb`, {
        method: "POST",
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(
            response,
            "The profile could not be pushed to QuickBooks. Try again.",
          ),
        );
      }
      const data = (await response.json()) as {
        success?: boolean;
        qbVendorId?: string;
        fieldsPushed?: string[];
        error?: string;
      };
      if (!data.success) {
        throw new ApiMessageError(
          data.error?.trim() ||
            "The profile could not be pushed to QuickBooks. Try again.",
        );
      }
      setStatus("success");
      setMessage(
        `Pushed to QB vendor ${data.qbVendorId}: ${data.fieldsPushed?.length ? data.fieldsPushed.join(", ") : "no changes"}.`,
      );
      setConfirming(false);
    } catch (error) {
      setStatus("error");
      setMessage(
        displayErrorMessage(
          error,
          "The profile could not be pushed to QuickBooks. Try again.",
        ),
      );
    }
  }

  if (!confirming) {
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
            setMessage(null);
          }}
          className="text-[10px] uppercase tracking-widest px-3 py-1.5 border rounded-sm font-[family-name:var(--font-heading)] transition-colors border-steel/40 text-steel hover:bg-steel/10"
        >
          Send to QuickBooks
        </button>
        {message ? (
          <span
            className={`text-[10px] ${status === "error" ? "text-red-300" : "text-[#3b654d]"}`}
          >
            {message}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-[11px] text-chrome">
        Overwrite the QB vendor profile with Production Engine fields?
      </span>
      <button
        type="button"
        onClick={execute}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest px-3 py-1.5 rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 bg-steel/20 text-steel hover:bg-steel/30 border border-steel/40"
      >
        {status === "sending" ? "Pushing..." : "Yes, push"}
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          setMessage(null);
          setStatus("idle");
        }}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Cancel
      </button>
      {status === "error" && message ? (
        <span className="text-[10px] text-red-300">{message}</span>
      ) : null}
    </div>
  );
}
