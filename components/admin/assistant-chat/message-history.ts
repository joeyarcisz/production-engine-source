/**
 * Shared persistence shape and converters for the Assistant Producer
 * chat thread.
 *
 * The chat endpoint persists every turn to `AssistantMessage` (text in
 * `content`, tool calls in `toolCalls`, tool results in `toolResults`).
 * Both the panel surface (AssistantChatPanel) and the project-header
 * inline strip (AssistantResponseStrip via ProjectAssistantPromptBar)
 * hydrate from `GET /api/production/projects/[id]/chat/messages` and
 * need to convert the stored rows into the UIMessage shape `useChat`
 * expects.
 *
 * Lives here (not next to the chat panel) so the strip can surface
 * cross-session stranded approval proposals on mount without
 * re-implementing the orphan-tool-use cleanup that Anthropic's history
 * validation demands.
 */

import type { UIMessage } from "ai";

export interface StoredMessage {
  id: string;
  role: string;
  content: string;
  toolCalls: unknown;
  toolResults: unknown;
  createdAt: string;
  model: string | null;
}

interface StoredToolCall {
  id?: string;
  toolCallId?: string;
  toolName: string;
  args?: unknown;
  input?: unknown;
}

interface StoredToolResult {
  toolCallId: string;
  toolName: string;
  result?: unknown;
  output?: unknown;
}

export function convertStoredToUIMessage(stored: StoredMessage): UIMessage {
  const parts: UIMessage["parts"] = [];

  if (stored.role === "assistant") {
    const toolCalls = (stored.toolCalls as StoredToolCall[] | null) ?? [];
    const toolResults =
      (stored.toolResults as StoredToolResult[] | null) ?? [];
    const resultsById = new Map(toolResults.map((r) => [r.toolCallId, r]));

    // Drop any tool_use without a matching tool_result. Anthropic
    // rejects any conversation history that contains an orphan
    // tool_use, so if we restore one from storage and the user sends a
    // new turn, the whole project's chat 400s and is unrecoverable.
    // This filter heals any pre-existing corruption on the next page
    // load.
    for (const tc of toolCalls) {
      const toolCallId = tc.id ?? tc.toolCallId;
      if (!toolCallId) continue;
      const result = resultsById.get(toolCallId);
      if (!result) continue;
      parts.push({
        type: `tool-${tc.toolName}` as `tool-${string}`,
        toolCallId,
        state: "output-available",
        input: "args" in tc ? tc.args : tc.input,
        output: "result" in result ? result.result : result.output,
      } as unknown as UIMessage["parts"][number]);
    }

    if (stored.content) {
      parts.push({ type: "text", text: stored.content });
    }
  } else {
    parts.push({ type: "text", text: stored.content });
  }

  return {
    id: stored.id,
    role: stored.role as UIMessage["role"],
    parts,
  } as UIMessage;
}

function extractTextFromParts(message: UIMessage): string {
  return (message.parts ?? [])
    .filter((part): part is { type: "text"; text: string } => {
      return (
        part.type === "text" &&
        typeof (part as { text?: unknown }).text === "string"
      );
    })
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function toolOutputFromPart(part: UIMessage["parts"][number]): unknown {
  return (part as { output?: unknown; result?: unknown }).output ?? (part as { result?: unknown }).result;
}

function failureTextFromOutput(output: unknown): string | null {
  if (!output || typeof output !== "object") return null;
  const record = output as Record<string, unknown>;
  const httpStatus =
    typeof record.httpStatus === "number"
      ? record.httpStatus
      : typeof record.status === "number"
        ? record.status
        : null;
  const failed =
    record.__toolFailed === true ||
    record.ok === false ||
    record.status === "failed" ||
    (httpStatus != null && httpStatus >= 400);
  if (!failed) return null;

  const body = record.body;
  const bodyError =
    body && typeof body === "object" && "error" in body
      ? String((body as { error?: unknown }).error)
      : null;
  const error =
    typeof record.error === "string"
      ? record.error
      : bodyError ?? (httpStatus != null ? `HTTP ${httpStatus}` : "failed");
  return httpStatus != null ? `HTTP ${httpStatus}: ${error}` : error;
}

function summarizeToolFailures(message: UIMessage): string {
  const failures = (message.parts ?? [])
    .map((part) => {
      const type = part.type as string;
      if (!type.startsWith("tool-") && type !== "dynamic-tool") return null;
      const toolName =
        type === "dynamic-tool"
          ? String((part as { toolName?: unknown }).toolName ?? "dynamic-tool")
          : type.slice("tool-".length);
      const failure = failureTextFromOutput(toolOutputFromPart(part));
      return failure ? `${toolName} failed (${failure.slice(0, 220)})` : null;
    })
    .filter((item): item is string => Boolean(item));

  if (failures.length === 0) return "";
  return `[Prior tool failure: ${failures.slice(0, 4).join("; ")}]`;
}

function summarizeToolParts(message: UIMessage): string {
  const toolNames = Array.from(
    new Set(
      (message.parts ?? [])
        .map((part) => part.type as string)
        .filter((type) => type.startsWith("tool-") || type === "dynamic-tool")
        .map((type) =>
          type === "dynamic-tool" ? "dynamic-tool" : type.slice("tool-".length),
        ),
    ),
  );

  if (toolNames.length === 0) return "";
  return `[Prior assistant turn used tools: ${toolNames.join(", ")}]`;
}

/**
 * Retrieval tools whose output carries KB grounding the model will want on
 * later turns. Kept in sync with the retrieval tools in
 * lib/project-assistant-tools.ts, which is where search_kb and multi_kb_search
 * are actually defined here. This named the donor's lib/assistant-chat-tools.ts,
 * so the file you had to check when adding a tool was one that does not exist.
 */
const RETRIEVAL_TOOL_NAMES = new Set([
  "multi_kb_search",
  "search_kb",
  "search_rates",
  "fetch_related_chunks",
]);

// Caps keep the retrieval summary a compact memory aid (key facts + sources),
// not a re-injection of full chunks, which would bloat every follow-up turn.
const RETRIEVAL_PER_SOURCE_MAX = 320;
const RETRIEVAL_TOTAL_MAX = 1400;

function collectRetrievalSnippets(output: unknown, into: string[]): void {
  if (!output || typeof output !== "object") return;
  const o = output as Record<string, unknown>;
  // fetch_related_chunks: top-level `context` string.
  if (typeof o.context === "string" && o.context.trim()) {
    into.push(o.context.trim());
  }
  // search_kb / multi_kb_search: `results[].context`.
  if (Array.isArray(o.results)) {
    for (const r of o.results) {
      const ctx = r && typeof r === "object" ? (r as Record<string, unknown>).context : null;
      if (typeof ctx === "string" && ctx.trim()) into.push(ctx.trim());
    }
  }
  // search_rates: `mentions[].text` (+ citation anchor).
  if (Array.isArray(o.mentions)) {
    for (const m of o.mentions) {
      if (!m || typeof m !== "object") continue;
      const mm = m as Record<string, unknown>;
      const text = typeof mm.text === "string" ? mm.text.trim() : "";
      if (!text) continue;
      const anchor =
        typeof mm.citationAnchor === "string" && mm.citationAnchor
          ? mm.citationAnchor
          : typeof mm.sourcePath === "string"
            ? mm.sourcePath
            : "";
      into.push(anchor ? `${text} [Source: ${anchor}]` : text);
    }
  }
}

/**
 * Build a COMPACT, model-facing summary of what the retrieval tools in this
 * assistant turn returned, so grounding survives into later turns even though
 * the raw tool parts are collapsed out of history (see
 * compactMessagesForAssistantRequest and the server-side sanitizeMessages in
 * the project chat route, which keeps a mirrored copy of this logic; keep the
 * two in sync).
 *
 * Without this, a fact that was retrieved but never written into the
 * assistant's prior answer is lost, and a follow-up turn must re-retrieve or
 * answer from memory. Deliberately capped: a memory aid (key facts +
 * [Source: ...] labels), not a re-injection of full chunks.
 */
export function summarizeRetrievalContext(message: UIMessage): string {
  const snippets: string[] = [];
  for (const part of message.parts ?? []) {
    const type = part.type as string;
    if (!type.startsWith("tool-") && type !== "dynamic-tool") continue;
    const toolName =
      type === "dynamic-tool"
        ? String((part as { toolName?: unknown }).toolName ?? "")
        : type.slice("tool-".length);
    if (!RETRIEVAL_TOOL_NAMES.has(toolName)) continue;
    const output = toolOutputFromPart(part);
    if (failureTextFromOutput(output)) continue; // failures handled by summarizeToolFailures
    collectRetrievalSnippets(output, snippets);
  }
  if (snippets.length === 0) return "";

  const trimmed = snippets.map((s) => {
    const oneLine = s.replace(/\s+/g, " ").trim();
    return oneLine.length > RETRIEVAL_PER_SOURCE_MAX
      ? `${oneLine.slice(0, RETRIEVAL_PER_SOURCE_MAX)}...`
      : oneLine;
  });
  let joined = trimmed.join(" || ");
  if (joined.length > RETRIEVAL_TOTAL_MAX) joined = `${joined.slice(0, RETRIEVAL_TOTAL_MAX)}...`;
  return `[Retrieved earlier this conversation (compacted; re-call the tool for exact or full text): ${joined}]`;
}

/**
 * Keep request payloads small and model-safe.
 *
 * Hydrated messages may contain large tool outputs for rendering chips.
 * Sending those back through the chat transport can create oversized
 * browser requests and can also reintroduce tool history that the server
 * intentionally collapses before model replay. The server loads current
 * project state on every turn, so text-only recent context is enough.
 */
export function compactMessagesForAssistantRequest(
  messages: UIMessage[],
  limit = 12,
): UIMessage[] {
  return messages.slice(-limit).flatMap((message) => {
    const text = [
      extractTextFromParts(message),
      summarizeRetrievalContext(message),
      summarizeToolFailures(message),
    ]
      .filter(Boolean)
      .join("\n")
      .trim() || summarizeToolParts(message);
    if (!text) return [];
    return [
      {
        id: message.id,
        role: message.role,
        parts: [{ type: "text" as const, text }],
      } as UIMessage,
    ];
  });
}

/**
 * Returns true if any stored message contains a tool result that's
 * still awaiting a producer decision. Used by the header strip to
 * decide whether to force-open on mount: if a stranded send_email /
 * remove_crew_member / remove_equipment proposal exists from a prior
 * session, surface it so the producer can resolve without hunting for
 * the chat panel.
 *
 * A result is "pending" when:
 *  - it has `__requiresApproval === true`, and
 *  - `__decision` is neither "approved" nor "denied" (i.e. the
 *    /approve | /deny endpoints have not yet stamped the row).
 */
export function hasPendingProposal(stored: StoredMessage[]): boolean {
  for (const message of stored) {
    if (message.role !== "assistant") continue;
    const results = (message.toolResults as StoredToolResult[] | null) ?? [];
    for (const r of results) {
      const out = "result" in r ? r.result : r.output;
      if (!out || typeof out !== "object") continue;
      const o = out as Record<string, unknown>;
      if (o.__requiresApproval !== true) continue;
      if (o.__decision === "approved" || o.__decision === "denied") continue;
      return true;
    }
  }
  return false;
}
