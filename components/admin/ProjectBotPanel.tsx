"use client";

import { isCreditsExhaustedMessage } from "@/lib/ai-stream-error";

/**
 * ProjectBotPanel, the shared chat surface for per-project specialist bots
 * (CastBot, CrewBot, GearBot). Always-visible composer + quick prompts so
 * the bot is the primary decision tool on its tab, not an afterthought.
 *
 * Conversation history mounts below the composer once messages exist.
 * Steel-top accent stripe matches the prominence treatment used elsewhere
 * in the admin (ProductionBook, SignatureClickwrap).
 *
 * Slim wrappers live at:
 *   components/cast/CastBotPanel.tsx
 *   components/crew/CrewBotPanel.tsx
 *   components/equipment/GearBotPanel.tsx
 *
 * Note: the heavier multi-feature assistant (approval cards, history
 * persistence) is `components/admin/AssistantChatPanel.tsx`, which has
 * different responsibilities and is intentionally NOT consolidated here.
 */
import {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
  type ReactNode,
} from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";

export interface ProjectBotQuickPrompt {
  label: string;
  prompt: string;
}

interface ProjectBotPanelProps {
  botName: string;
  /** Render a ™ after the bot name in the panel heading. Opt-in per bot so
   *  only trademarked specialist names (CrewBot) carry the mark, not every
   *  panel that shares this component. Heading-only: the aria-label and
   *  placeholder keep the plain name so screen readers don't announce it. */
  trademark?: boolean;
  roleLabel: string;
  capabilityBlurb?: string;
  quickPrompts: ProjectBotQuickPrompt[];
  apiEndpoint: string;
  placeholder: string;
  disabledReason?: string;
  onMutated?: () => void;
  condenseLongAssistantOutput?: boolean;
  assistantMessageActions?: (args: {
    message: UIMessage;
    text: string;
    isStreaming: boolean;
  }) => ReactNode;
}

export default function ProjectBotPanel({
  botName,
  trademark = false,
  roleLabel,
  capabilityBlurb,
  quickPrompts,
  apiEndpoint,
  placeholder,
  disabledReason,
  onMutated,
  condenseLongAssistantOutput = false,
  assistantMessageActions,
}: ProjectBotPanelProps) {
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const prevMessageCountRef = useRef(0);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: apiEndpoint,
        credentials: "include",
      }),
    [apiEndpoint],
  );

  const { messages, sendMessage, setMessages, status, error } = useChat({ transport });

  const isStreaming = status === "streaming" || status === "submitted";

  // After every completed assistant turn, ping the parent so the surrounding
  // tab can re-fetch (the bot may have mutated the roster / equipment list,
  // and the rest of the page needs to reflect it).
  useEffect(() => {
    if (status !== "ready") return;
    if (messages.length === prevMessageCountRef.current) return;
    prevMessageCountRef.current = messages.length;
    if (messages.length === 0) return;
    onMutated?.();
  }, [status, messages.length, onMutated]);

  // Auto-scroll the conversation pane on new messages. Gated on length > 0
  // so the empty-state mount doesn't trigger a no-op scroll.
  useEffect(() => {
    if (messages.length === 0 || !bottomRef.current) return;
    bottomRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isStreaming]);

  const handleSend = useCallback(
    (text?: string) => {
      if (disabledReason) return;
      const value = (text ?? input).trim();
      if (!value || isStreaming) return;
      sendMessage({ text: value });
      setInput("");
    },
    [disabledReason, input, isStreaming, sendMessage],
  );

  const hasMessages = messages.length > 0;
  const hasQuickPrompts = quickPrompts.length > 0;

  const composer = (
    <div className="flex items-stretch gap-2 px-4 py-3">
      <input
        type="text"
        aria-label={`Ask ${botName}`}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
        placeholder={disabledReason ?? placeholder}
        disabled={Boolean(disabledReason) || isStreaming}
        className="min-w-0 flex-1 bg-black/60 border border-card-border px-3 py-2 text-sm text-chrome focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel disabled:opacity-50"
      />
      <button
        type="button"
        onClick={() => handleSend()}
        disabled={Boolean(disabledReason) || isStreaming || input.trim().length === 0}
        className="bg-steel text-black px-4 py-2 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 disabled:opacity-40 font-[family-name:var(--font-heading)]"
      >
        {isStreaming ? "..." : "Send"}
      </button>
    </div>
  );

  return (
    <div className="dashboard-card border-t-2 border-t-steel">
      <div className="dashboard-card-header">
        <h2 className="text-base uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {botName}
          {trademark ? (
            <sup className="align-super text-[0.4em] tracking-normal">™</sup>
          ) : null}
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] ml-2">
          {roleLabel}
        </span>
        {isStreaming && (
          <span className="ml-2 inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span className="text-[10px] uppercase tracking-widest text-amber-400 font-[family-name:var(--font-heading)]">
              Working...
            </span>
          </span>
        )}
        {hasMessages && !isStreaming && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="ml-auto text-[10px] uppercase tracking-widest text-chrome hover:text-white font-[family-name:var(--font-heading)]"
          >
            Clear chat
          </button>
        )}
      </div>

      {!hasMessages && (
        <>
          {capabilityBlurb ? (
            <p className="px-4 pt-3 text-[11px] text-muted">{capabilityBlurb}</p>
          ) : null}

          {hasQuickPrompts && (
            <div className="px-4 pt-3 pb-1">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
                Try:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp.label}
                    type="button"
                    onClick={() => handleSend(qp.prompt)}
                    disabled={Boolean(disabledReason) || isStreaming}
                    className="text-[11px] uppercase tracking-widest text-steel hover:text-white border border-card-border hover:border-steel px-3 py-1.5 font-[family-name:var(--font-heading)] disabled:opacity-40 transition-colors"
                  >
                    {qp.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pb-1">{composer}</div>
          {disabledReason ? (
            <p className="px-4 pb-3 text-[11px] text-muted">{disabledReason}</p>
          ) : null}
        </>
      )}

      {hasMessages && (
        <>
          <div className="max-h-[240px] overflow-y-auto px-4 py-3 space-y-3 border-b border-card-border">
            {messages.map((m) => (
              <MessageRow
                key={m.id}
                message={m}
                condenseLongAssistantOutput={condenseLongAssistantOutput}
                assistantMessageActions={assistantMessageActions}
                isStreaming={isStreaming}
              />
            ))}
            {isStreaming && status === "submitted" && (
              <p className="text-xs text-muted italic">Thinking...</p>
            )}
            {error && (
              <p className="text-xs text-red-400 border-l-2 border-red-400 pl-3">
                {isCreditsExhaustedMessage(error?.message)
                  ? error?.message
                  : "The assistant hit an error. Send that again."}
              </p>
            )}
            <div ref={bottomRef} />
          </div>
          {composer}
        </>
      )}
    </div>
  );
}

function MessageRow({
  message,
  condenseLongAssistantOutput,
  assistantMessageActions,
  isStreaming,
}: {
  message: UIMessage;
  condenseLongAssistantOutput: boolean;
  assistantMessageActions?: (args: {
    message: UIMessage;
    text: string;
    isStreaming: boolean;
  }) => ReactNode;
  isStreaming: boolean;
}) {
  const isUser = message.role === "user";
  const parts = message.parts ?? [];
  const assistantText = !isUser ? partsToText(parts) : "";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[88%] space-y-1.5 ${
          isUser
            ? "bg-steel text-black px-3 py-2"
            : "bg-black/60 border border-card-border px-3 py-2 text-chrome"
        }`}
      >
        {parts.map((part, i) => {
          const type = part.type as string;
          if (type === "text") {
            const text = (part as { text: string }).text;
            return condenseLongAssistantOutput && !isUser ? (
              <CondensedAssistantText key={i} text={text} />
            ) : (
              <p key={i} className="text-sm whitespace-pre-wrap leading-relaxed">
                {text}
              </p>
            );
          }
          if (type.startsWith("tool-") || type === "dynamic-tool") {
            const toolName =
              type === "dynamic-tool"
                ? ((part as { toolName?: string }).toolName ?? "tool")
                : type.replace(/^tool-/, "");
            const state = (part as { state?: string }).state ?? "input-available";
            const input = (part as { input?: unknown }).input;
            const output = (part as { output?: unknown }).output;
            return (
              <ToolChip
                key={i}
                toolName={toolName}
                state={state}
                input={input}
                output={output}
              />
            );
          }
          return null;
        })}
        {!isUser && assistantText.trim().length > 0 && assistantMessageActions ? (
          <div className="border-t border-card-border/70 pt-2">
            {assistantMessageActions({
              message,
              text: assistantText,
              isStreaming,
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function partsToText(parts: UIMessage["parts"]): string {
  return (parts ?? [])
    .filter(
      (part): part is { type: "text"; text: string } =>
        part.type === "text" &&
        typeof (part as { text?: unknown }).text === "string",
    )
    .map((part) => part.text)
    .join("\n\n");
}

function splitAssistantText(text: string) {
  const lines = text.split(/\r?\n/);
  const sections: Array<{ title: string; body: string }> = [];
  let title = "Response";
  let body: string[] = [];

  const flush = () => {
    const content = body.join("\n").trim();
    if (content) sections.push({ title, body: content });
    body = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const heading = trimmed.match(/^#{1,4}\s+(.+)$/);
    const boldHeading = trimmed.match(/^\*\*([^*]{3,90})\*\*:?\s*$/);
    const colonHeading =
      /^[A-Z][A-Za-z0-9 &/+\-()]{3,90}:$/.test(trimmed) &&
      !trimmed.includes("|");

    if (heading || boldHeading || colonHeading) {
      flush();
      title = heading?.[1] ?? boldHeading?.[1] ?? trimmed.replace(/:$/, "");
      continue;
    }

    if (trimmed === "---") {
      flush();
      title = "Next Section";
      continue;
    }

    body.push(line);
  }
  flush();

  return sections.length > 0 ? sections : [{ title: "Response", body: text }];
}

function CondensedAssistantText({ text }: { text: string }) {
  const isLong = text.length > 1100 || text.split(/\r?\n/).length > 18;
  if (!isLong) {
    return <p className="text-sm whitespace-pre-wrap leading-relaxed">{text}</p>;
  }

  const sections = splitAssistantText(text);
  return (
    <div className="space-y-2">
      {sections.map((section, index) => (
        <details
          key={`${section.title}-${index}`}
          className="border border-card-border/70 bg-black/40"
          open={index < 2}
        >
          <summary className="cursor-pointer px-2 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-steel">
            {section.title}
          </summary>
          <div className="border-t border-card-border/70 px-2 py-2 text-sm whitespace-pre-wrap leading-relaxed text-chrome">
            {section.body}
          </div>
        </details>
      ))}
      <details className="border border-card-border/70 bg-black/30">
        <summary className="cursor-pointer px-2 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-muted">
          Raw output
        </summary>
        <div className="border-t border-card-border/70 px-2 py-2 text-sm whitespace-pre-wrap leading-relaxed text-chrome">
          {text}
        </div>
      </details>
    </div>
  );
}

function ToolChip({
  toolName,
  state,
  input,
  output,
}: {
  toolName: string;
  state: string;
  input: unknown;
  output: unknown;
}) {
  const [open, setOpen] = useState(false);
  const isError =
    output &&
    typeof output === "object" &&
    output !== null &&
    "error" in output;
  const statusColor = isError
    ? "text-red-400 border-red-400/40"
    : state === "output-available"
      ? "text-emerald-400 border-emerald-400/40"
      : "text-amber-400 border-amber-400/40";

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 text-[10px] uppercase tracking-widest border px-2 py-0.5 font-[family-name:var(--font-heading)] ${statusColor}`}
      >
        <span>{toolName}</span>
        <span className="text-muted">
          {state === "output-available"
            ? isError
              ? "error"
              : "done"
            : "running"}
        </span>
        <span className="text-muted">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="text-[10px] font-mono bg-black/70 border border-card-border p-2 space-y-2 overflow-x-auto">
          {input !== undefined && (
            <div>
              <p className="text-muted uppercase tracking-widest">Input</p>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(input, null, 2)}
              </pre>
            </div>
          )}
          {output !== undefined && (
            <div>
              <p className="text-muted uppercase tracking-widest">Output</p>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(output, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
