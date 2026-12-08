"use client";

import { isCreditsExhaustedMessage } from "@/lib/ai-stream-error";

import { useState, useRef, useEffect, useMemo } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { isScopePacketToolInput, type ScopePacketToolInput } from "@/lib/scope-engine-types";
import {
  hasFailedToolPart,
  isToolPartError,
  isToolPartSuccess,
} from "@/lib/ai-tool-part-state";

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1 ml-1">
      <span className="w-1.5 h-1.5 rounded-full bg-steel animate-pulse" />
      <span
        className="w-1.5 h-1.5 rounded-full bg-steel animate-pulse"
        style={{ animationDelay: "150ms" }}
      />
      <span
        className="w-1.5 h-1.5 rounded-full bg-steel animate-pulse"
        style={{ animationDelay: "300ms" }}
      />
    </span>
  );
}

interface AskScopeQuestionInput {
  text: string;
  options?: string[];
  context: string;
  impact: string;
}

interface ScopeEngineChatProps {
  briefId: string;
  briefStatus?: string;
  hasSnapshot?: boolean;
  /**
   * The brief is parked at `analyzing` from a run that never finished, and
   * enough time has passed that no run can still be in flight. Treat it as
   * runnable so the workspace's primary button is not permanently inert.
   */
  scopeRunResumable?: boolean;
  correctionNotes?: string | null;
  regenerateSignal?: number;
  onPacketCommitted?: (snapshotId: string) => void;
}

const DEFAULT_SEED_PROMPT =
  "Generate the brief breakdown from the brief above. Use the brief text verbatim, make reasonable assumptions, and ask at most one clarifying question if truly necessary.";

export default function ScopeEngineChat({
  briefId,
  briefStatus,
  hasSnapshot,
  scopeRunResumable = false,
  correctionNotes,
  regenerateSignal = 0,
  onPacketCommitted,
}: ScopeEngineChatProps) {
  const [input, setInput] = useState("");
  // "idle" | "saving" | "error": only updated inside async callbacks, never synchronously in effects.
  const [commitState, setCommitState] = useState<"idle" | "saving" | "error">("idle");
  // The packet key whose durable save has succeeded. Comparing it to the
  // current packet's key tells us, by derivation, whether THIS packet is
  // committed, so the single job status never reads "ready" before the save
  // lands and a fresh packet drops straight back to "saving" without any
  // synchronous setState inside the commit effect.
  const [committedKey, setCommittedKey] = useState<string | null>(null);
  const committedPacketKeyRef = useRef<string | null>(null);
  const autoFiredRef = useRef(false);
  const lastRegenerateSignalRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/scope-engine/briefs/${briefId}/generate`,
      }),
    [briefId],
  );

  const { messages, sendMessage, status, error } = useChat({ transport });

  const isStreaming = status === "streaming" || status === "submitted";
  const hasError = status === "error" || Boolean(error);

  const { packet, pendingQuestion } = useMemo(() => {
    let foundPacket: ScopePacketToolInput | null = null;
    let question: AskScopeQuestionInput | null = null;

    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        // After PR #72 added an execute() to generate_scope_packet, the state
        // transitions from input-streaming to input-available to
        // output-available as the tool resolves. Accept both terminal success
        // states so the packet is captured regardless of whether the tool has
        // fully resolved yet.
        if (part.type === "tool-generate_scope_packet" && isToolPartSuccess(part)) {
          const candidate = (part as unknown as { input: unknown }).input;
          if (isScopePacketToolInput(candidate)) {
            foundPacket = candidate;
          }
        }
        if (part.type === "tool-ask_scope_question" && isToolPartSuccess(part)) {
          question = (part as unknown as { input: AskScopeQuestionInput }).input;
        }
      }
    }

    return { packet: foundPacket, pendingQuestion: question };
  }, [messages]);

  // A tool part that ends in input-error or output-error means the run
  // finished and produced nothing usable. Without this the packet is null, no
  // commit fires, and the transcript still claims the packet was drafted.
  const toolCallFailed = useMemo(
    () =>
      hasFailedToolPart(messages, [
        "tool-generate_scope_packet",
        "tool-ask_scope_question",
      ]),
    [messages],
  );

  const packetCommitKey = useMemo(
    () => (packet ? JSON.stringify(packet) : null),
    [packet],
  );

  // Commit each unique packet when it appears and streaming is done. This
  // allows correction-driven regenerations to supersede the old snapshot in
  // the same chat session instead of only saving the first packet.
  useEffect(() => {
    if (!packet) return;
    if (!packetCommitKey) return;
    if (isStreaming) return;
    if (committedPacketKeyRef.current === packetCommitKey) return;

    committedPacketKeyRef.current = packetCommitKey;

    // All setState stays inside the async callbacks (the repo forbids
    // synchronous setState in an effect). The job status shows "saving"
    // meanwhile because the derivation below treats an uncommitted packet as
    // saving until committedKey catches up.
    fetch(`/api/scope-engine/briefs/${briefId}/generate/commit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packet }),
    })
      .then((res) => {
        if (!res.ok) {
          setCommitState("error");
          return;
        }
        return res.json().then((data: { snapshotId?: string }) => {
          setCommitState("idle");
          setCommittedKey(packetCommitKey);
          if (data.snapshotId) onPacketCommitted?.(data.snapshotId);
        });
      })
      .catch(() => setCommitState("error"));
  }, [packet, packetCommitKey, isStreaming, briefId, onPacketCommitted]);

  // THIS packet is committed only when its key matches the last successfully
  // saved key. A fresh packet has a new key, so it is "saving" until its own
  // save lands, never inheriting the prior packet's "ready".
  const committed = Boolean(packetCommitKey && committedKey === packetCommitKey);

  // The single scope-engine job status. Streaming -> building, then saving,
  // then ready only once the commit has durably saved. One label at a time.
  type ScopeJob = "idle" | "building" | "saving" | "ready" | "failed";
  const job: ScopeJob = hasError
    ? "failed"
    : isStreaming
      ? "building"
      : commitState === "error"
        ? "failed"
        : packet
          ? committed
            ? "ready"
            : "saving"
          : toolCallFailed
            ? "failed"
            : "idle";
  const JOB_LABEL: Record<ScopeJob, string> = {
    idle: "",
    building: "Building brief breakdown",
    saving: "Saving brief breakdown",
    ready: "Ready for review",
    failed: "Scope assistant could not finish. Send again to retry.",
  };

  // Auto-scroll the messages container to the bottom whenever content
  // arrives or streaming starts. Without this, new assistant output and
  // the thinking indicator can render below the scrollable viewport and
  // stay invisible until the user manually scrolls the chat.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isStreaming, commitState, hasError]);

  // Auto-fire the scope engine once when the user lands on a brand-new brief
  // (status === "draft", no snapshot yet, no messages in this session). Without
  // this, the producer has to type something into the input before anything
  // happens, and it is not obvious that the brief rawText above is not already
  // being processed. Ref guard prevents re-fire within a page load.
  // A run that was interrupted (tab closed, navigation away) leaves the brief
  // at `analyzing`, because the route's reset only lives in its catch. Gating
  // purely on "draft" then made the workspace's own primary button do nothing,
  // permanently. A stale `analyzing` with no snapshot is resumable.
  const canAutoFire = briefStatus === "draft" || scopeRunResumable;
  const stalledOnStatus =
    !canAutoFire && !hasSnapshot && messages.length === 0 && !isStreaming;

  useEffect(() => {
    if (autoFiredRef.current) return;
    if (!canAutoFire) return;
    if (hasSnapshot) return;
    if (messages.length > 0) return;
    if (isStreaming) return;
    autoFiredRef.current = true;
    sendMessage({ text: DEFAULT_SEED_PROMPT });
  }, [canAutoFire, hasSnapshot, messages.length, isStreaming, sendMessage]);

  function startScopeRun() {
    if (isStreaming) return;
    autoFiredRef.current = true;
    sendMessage({ text: DEFAULT_SEED_PROMPT });
  }

  useEffect(() => {
    if (!regenerateSignal) return;
    if (lastRegenerateSignalRef.current === regenerateSignal) return;
    if (isStreaming) return;

    lastRegenerateSignalRef.current = regenerateSignal;
    const note = correctionNotes?.trim();
    sendMessage({
      text: note
        ? [
            "The previous brief breakdown was wrong. Regenerate the brief breakdown from the original brief using this producer correction as hard guidance:",
            note,
            "Do not repeat the prior interpretation unless the raw brief and correction both support it.",
          ].join("\n\n")
        : DEFAULT_SEED_PROMPT,
    });
  }, [regenerateSignal, correctionNotes, isStreaming, sendMessage]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isStreaming) return;
    const text = input.trim() || DEFAULT_SEED_PROMPT;
    sendMessage({ text });
    setInput("");
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="max-h-96 overflow-y-auto border border-card-border bg-card p-3">
        {messages.length === 0 && !isStreaming && hasSnapshot && (
          <p className="text-xs text-muted">
            Add context below or click Regenerate to rebuild the brief breakdown.
          </p>
        )}
        {messages.length === 0 && !isStreaming && !hasSnapshot && !stalledOnStatus && (
          <p className="text-xs text-muted">
            Preparing to generate the brief breakdown from your brief...
          </p>
        )}
        {stalledOnStatus && (
          <div className="text-xs">
            <p className="text-amber-400">
              Nothing is generating right now and no brief breakdown is saved.
              Start the run when you are ready.
            </p>
            <button
              type="button"
              onClick={startScopeRun}
              className="mt-2 bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black"
            >
              Start scope run
            </button>
          </div>
        )}
        {messages.map((m) => {
          const hasText = m.parts?.some((p) => p.type === "text" && p.text.trim().length > 0);
          // "drafted" is only true when the part actually carried a packet.
          // Reading a bare part type as success is what let a rejected tool
          // input render as a successful draft.
          const packetParts = m.parts?.filter(
            (p) => p.type === "tool-generate_scope_packet",
          );
          const firedPacket = packetParts?.some((p) => isToolPartSuccess(p));
          const failedPacket = packetParts?.some((p) => isToolPartError(p));
          const firedQuestion = m.parts?.some(
            (p) => p.type === "tool-ask_scope_question" && isToolPartSuccess(p),
          );
          return (
            <div
              key={m.id}
              className={`text-sm mb-3 ${m.role === "user" ? "text-steel" : "text-chrome"}`}
            >
              <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest mr-2">
                {m.role}
              </span>
              {m.parts?.map((p, i) => (p.type === "text" ? <span key={i}>{p.text}</span> : null))}
              {!hasText && m.role === "assistant" && firedPacket && (
                <span className="text-muted">
                  Brief breakdown drafted. See status below.
                </span>
              )}
              {!hasText && m.role === "assistant" && failedPacket && !firedPacket && (
                <span className="text-red-300">
                  The brief breakdown was built but could not be read back. Nothing
                  was saved.
                </span>
              )}
              {!hasText && m.role === "assistant" && firedQuestion && !firedPacket && (
                <span className="text-amber-400">
                  Asking a clarifying question: see the question card below.
                </span>
              )}
            </div>
          );
        })}
        {pendingQuestion && (
          <div className="mt-2 border border-card-border p-2 text-xs text-chrome">
            <p className="font-[family-name:var(--font-heading)] uppercase tracking-widest text-steel mb-1">
              Scope assistant asks
            </p>
            <p>{pendingQuestion.text}</p>
            {pendingQuestion.options && pendingQuestion.options.length > 0 && (
              <ul className="mt-2 list-disc pl-5">
                {pendingQuestion.options.map((opt, i) => (
                  <li key={i}>{opt}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-muted">Why it matters: {pendingQuestion.context}</p>
            <p className="text-muted">Impact: {pendingQuestion.impact}</p>
          </div>
        )}
        {/* One job status line inside the transcript. The single floating
            region below mirrors it for long-scroll briefs. */}
        {job !== "idle" && (
          <div className="mt-3 flex items-center gap-2 text-sm">
            <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
              Scope assistant
            </span>
            <span className={job === "failed" ? "text-red-300" : "text-chrome"}>
              {JOB_LABEL[job]}
            </span>
            {(job === "building" || job === "saving") && <ThinkingDots />}
            {job === "failed" && !isStreaming && (
              <button
                type="button"
                onClick={startScopeRun}
                className="border border-red-700 px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-red-300"
              >
                Retry
              </button>
            )}
          </div>
        )}
        {hasError && !isStreaming && (
          <p className="mt-2 text-xs text-red-300/80">
            {isCreditsExhaustedMessage(error?.message)
              ? error?.message
              : "The assistant hit an error. Send that again."}
          </p>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input aria-label="Add context, answer a question, or paste more of the brief"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Add context, answer a question, or paste more of the brief"
          className="flex-1 border border-card-border bg-transparent px-3 py-2 text-steel"
          disabled={isStreaming}
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors disabled:opacity-50"
          disabled={isStreaming}
        >
          {isStreaming ? (
            <>
              Thinking
              <ThinkingDots />
            </>
          ) : input.trim() ? (
            "Send"
          ) : (
            <>
              <span aria-hidden className="text-[11px] leading-none">
                ↻
              </span>
              {hasSnapshot || packet
                ? "Regenerate brief breakdown"
                : "Generate brief breakdown"}
            </>
          )}
        </button>
      </form>

      {/* The single floating status region: one role per job so a long-scroll
          brief always shows the current operation (and only one live region
          announces it). Ready is terminal-good and shown inline above, so it
          is not floated. */}
      {job !== "idle" && job !== "ready" && (
        <div
          role={job === "failed" ? "alert" : "status"}
          aria-live={job === "failed" ? "assertive" : "polite"}
          className={`pointer-events-none fixed bottom-6 right-6 z-50 flex max-w-sm items-center gap-3 border bg-card px-4 py-3 shadow-lg ${
            job === "failed" ? "border-red-700" : "border-steel"
          }`}
        >
          <span
            className={`font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest ${
              job === "failed" ? "text-red-400" : "text-steel"
            }`}
          >
            Scope assistant
          </span>
          <span
            className={`text-xs ${job === "failed" ? "text-red-300" : "text-chrome"}`}
          >
            {JOB_LABEL[job]}
          </span>
          {(job === "building" || job === "saving") && <ThinkingDots />}
        </div>
      )}
    </div>
  );
}
