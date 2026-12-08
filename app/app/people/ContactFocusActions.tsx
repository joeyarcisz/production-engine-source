"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ContactAttentionState } from "@/lib/contact-focus";

const ATTENTION_LABELS: Record<ContactAttentionState, string> = {
  follow_up_due: "Follow-up due",
  scheduled_follow_up: "Follow-up scheduled",
  needs_reply: "Needs reply",
  priority: "Priority",
  waiting_on_them: "Waiting on them",
  handled: "Handled",
  recent: "Recent",
};

function dueAtFor(offsetDays: number): string {
  const dueAt = new Date();
  dueAt.setDate(dueAt.getDate() + offsetDays);
  return dueAt.toISOString();
}

export default function ContactFocusActions({
  personId,
  attentionState,
  channel,
  live,
  followUp,
}: {
  personId: string;
  attentionState: ContactAttentionState | null;
  channel: "imessage" | "sms" | null;
  live: boolean;
  followUp: { id: string; title: string; dueAt: string } | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, request: () => Promise<Response>) {
    setBusy(key);
    setError(null);
    try {
      const response = await request();
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Update failed.");
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Update failed.");
    } finally {
      setBusy(null);
    }
  }

  if (!attentionState) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {ATTENTION_LABELS[attentionState]}
        </span>
        {attentionState === "needs_reply" && live && channel ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              run("handled", () =>
                fetch(`/api/people/${personId}/communication-state`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "handled", channel }),
                }),
              )
            }
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50"
          >
            {busy === "handled" ? "Saving..." : "Handled"}
          </button>
        ) : null}
      </div>
      {followUp ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-chrome">
          <span>{followUp.title}</span>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              run("complete", () =>
                fetch(`/api/people/${personId}/followups/${followUp.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "complete" }),
                }),
              )
            }
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50"
          >
            {busy === "complete" ? "Saving..." : "Done"}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {[0, 1].map((offset) => (
            <button
              key={offset}
              type="button"
              disabled={busy !== null}
              onClick={() =>
                run(`follow-up-${offset}`, () =>
                  fetch(`/api/people/${personId}/followups`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      title: "Follow up on conversation",
                      type: "check_in",
                      dueAt: dueAtFor(offset),
                    }),
                  }),
                )
              }
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50"
            >
              Follow up {offset === 0 ? "today" : "tomorrow"}
            </button>
          ))}
        </div>
      )}
      {error ? <p className="text-[10px] text-red-300">{error}</p> : null}
    </div>
  );
}
