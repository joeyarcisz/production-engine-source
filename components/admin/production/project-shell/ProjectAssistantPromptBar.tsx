"use client";

import { isCreditsExhaustedMessage } from "@/lib/ai-stream-error";

/**
 * Project header prompt input for the Assistant Producer.
 *
 * Mounts in the project shell's intel slot (row 2 between the sticky
 * header and the universal command bar). Earlier iterations used a
 * dropdown surface ("Open direct sourcing help"); this is a calm,
 * always-visible chat-style prompt input that submits directly into
 * the project's chat thread.
 *
 * Submission wires into the streaming chat endpoint at
 * `/api/production/projects/[id]/chat` via @ai-sdk/react useChat: the
 * same flow AssistantChatPanel uses. Tool writes from the assistant
 * (e.g. crew add, schedule update, field fill) refresh the parent page
 * on turn-complete so producers see changes land in their view.
 *
 * Owns the chat state (useChat) and passes the message/status/decision
 * handler down to AssistantResponseStrip, which surfaces the AP's reply
 * + tool count + any pending approval cards while a session is active.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { preparePromptForSubmit } from "@/lib/project-assistant-prompt";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import {
  compactMessagesForAssistantRequest,
  convertStoredToUIMessage,
  hasPendingProposal,
  type StoredMessage,
} from "@/components/admin/assistant-chat/message-history";
import AssistantResponseStrip from "./AssistantResponseStrip";

interface ProjectAssistantPromptBarProps {
  projectId: string;
}

export default function ProjectAssistantPromptBar({
  projectId,
}: ProjectAssistantPromptBarProps) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [streamRecoveryNotice, setStreamRecoveryNotice] = useState<
    string | null
  >(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  // Strip starts hidden so the header is calm on page load. Auto-opens
  // when the producer submits a new turn (see status effect below) and
  // can be closed with the × button on the strip.
  const [dismissed, setDismissed] = useState(true);
  const historyRequestRef = useRef(0);
  const prevStatusRef = useRef<string | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/production/projects/${projectId}/chat`,
        credentials: "include",
        prepareSendMessagesRequest: ({ messages }) => ({
          body: { messages: compactMessagesForAssistantRequest(messages) },
        }),
      }),
    [projectId],
  );

  const { sendMessage, status, error, messages, setMessages } = useChat({
    transport,
  });

  const isBusy = status === "streaming" || status === "submitted";

  // `revealPending` marks the two calls that establish state the producer
  // cannot see any other way: the mount hydrate, and the reload after a
  // dropped stream. When one of those fails, the header shows a thread that
  // is not the saved thread, and an unresolved approval card stays hidden, so
  // the failure has to be visible. The post-turn resync is the other case and
  // is handled below.
  const loadHistory = useCallback(
    async ({ revealPending = false }: { revealPending?: boolean } = {}) => {
      const requestId = ++historyRequestRef.current;
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/chat/messages?limit=40`,
          { credentials: "include" },
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "The assistant thread could not be loaded."),
          );
        }
        const data = (await res.json()) as { messages?: StoredMessage[] };
        if (requestId !== historyRequestRef.current) return null;
        const stored = data.messages ?? [];
        setMessages(stored.map(convertStoredToUIMessage));
        setHistoryError(null);
        if (revealPending && hasPendingProposal(stored)) {
          setDismissed(false);
        }
        return stored.length;
      } catch (error) {
        if (requestId !== historyRequestRef.current) return null;
        if (revealPending) {
          setHistoryError(loadFailureMessage(error, "the assistant thread"));
        } else {
          // failure-honesty: silent because this is the post-turn resync. The
          // turn the producer just watched stream is still on screen from
          // useChat, and router.refresh() re-renders the project view from the
          // server, so nothing on screen is wrong when this one misses.
        }
        return null;
      }
    },
    [projectId, setMessages],
  );

  // Refresh the page when a turn finishes so AP tool writes (crew adds,
  // field fills, etc.) land in the rendered view below. The dismiss
  // state is driven from the turn-start sites (handleSubmit,
  // handleProposalDecided), not from this effect, to keep render
  // cascades out of the status transition.
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if ((prev !== "streaming" && prev !== "submitted") || status !== "ready") {
      return;
    }

    const timeout = window.setTimeout(() => {
      void loadHistory();
      router.refresh();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [status, router, loadHistory]);

  // Hydrate recent context on mount so follow-up prompts in the header
  // continue the same conversation after navigation. Keep the strip
  // closed unless there is an unresolved approval card.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const timeout = window.setTimeout(() => {
      void loadHistory({ revealPending: true });
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [loadHistory]);

  const recoveredErrorRef = useRef<Error | null>(null);
  useEffect(() => {
    if (!error || isBusy || recoveredErrorRef.current === error) return;
    recoveredErrorRef.current = error;

    let cancelled = false;
    const timeout = window.setTimeout(() => {
      void (async () => {
        const count = await loadHistory({ revealPending: true });
        if (cancelled) return;
        if (count !== null) {
          setDismissed(false);
          setStreamRecoveryNotice(
            "The connection dropped after the Assistant Producer started working. I reloaded the saved thread.",
          );
          router.refresh();
        }
      })();
    }, 750);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [error, isBusy, loadHistory, router]);

  function handleSubmit() {
    const prepared = preparePromptForSubmit(input);
    if (!prepared || isBusy) return;
    setStreamRecoveryNotice(null);
    recoveredErrorRef.current = null;
    historyRequestRef.current++;
    sendMessage({ text: prepared });
    setInput("");
    setDismissed(false);
  }

  // When the producer resolves a gated proposal (Run / Skip), inject a
  // synthetic user message so the model continues with awareness of the
  // decision instead of looping on the original __requiresApproval
  // result. Mirrors the pattern in AssistantChatPanel. Reopen the strip
  // because this kicks off a new turn.
  const handleProposalDecided = useCallback(
    (toolName: string, decision: "approved" | "denied", result?: unknown) => {
      setStreamRecoveryNotice(null);
      recoveredErrorRef.current = null;
      const text =
        decision === "approved"
          ? `Ran ${toolName}. Result: ${typeof result === "string" ? result : JSON.stringify(result)}`
          : `Skipped ${toolName}. Do not retry: continue with a different useful step.`;
      historyRequestRef.current++;
      sendMessage({ text });
      setDismissed(false);
    },
    [sendMessage],
  );

  const canSend = preparePromptForSubmit(input) !== null && !isBusy;
  const showStrip = !dismissed && (isBusy || !!error || messages.length > 0);
  const currentTurnId = messages.findLast((message) => message.role === "user")?.id;

  return (
    <section className="border-b border-card-border bg-black px-5 py-2.5">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
        className="flex items-stretch gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask Assistant Producer…"
          aria-label="Ask Assistant Producer"
          disabled={isBusy}
          autoComplete="off"
          className="min-w-0 flex-1 border border-card-border bg-[#060606] px-3 py-2 text-[13px] tracking-[0.01em] text-steel placeholder:text-muted focus:border-chrome focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send"
          title="Send"
          className="inline-flex items-center justify-center border border-card-border bg-[#060606] px-3 text-chrome transition-colors hover:border-chrome hover:text-steel disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isBusy ? <BusyIcon /> : <SendIcon />}
        </button>
      </form>
      {streamRecoveryNotice ? (
        <p className="mt-1.5 text-[11px] text-amber-300">
          {streamRecoveryNotice}
        </p>
      ) : error ? (
        <p className="mt-1.5 text-[11px] text-red-300">
          {isCreditsExhaustedMessage(error?.message)
            ? error?.message
            : "The assistant hit an error. Send that again."}
        </p>
      ) : null}
      {historyError ? (
        <LoadFailureNotice
          compact
          what="the assistant thread"
          detail={historyError}
          onRetry={() => void loadHistory({ revealPending: true })}
          className="mt-1.5"
        />
      ) : null}
      {showStrip && (
        <AssistantResponseStrip
          key={currentTurnId}
          projectId={projectId}
          messages={messages}
          isBusy={isBusy}
          hasError={!!error}
          onDismiss={() => setDismissed(true)}
          onProposalDecided={handleProposalDecided}
        />
      )}
    </section>
  );
}

function SendIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
      aria-hidden
    >
      <path d="M5 12h14" />
      <path d="m13 5 7 7-7 7" />
    </svg>
  );
}

function BusyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 animate-spin"
      aria-hidden
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}
