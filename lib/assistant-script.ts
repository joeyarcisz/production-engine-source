/**
 * Assistant Producer: script-focused tool calls.
 *
 * Three narrow generators that live outside `runAssistantDecision()` because
 * they don't fit the producer_decision schema:
 *   - draftScriptFromBrief: writes a Script v1 body from a Brief.
 *   - extractShotListFromScript: produces structured scenes + shots from a script.
 *   - extractEntitiesFromScript: pulls locations / talent / VO sections.
 *
 * Every call logs an AssistantRun row with a stable decisionMode string, which
 * is what a producer accept/reject feedback loop would key on.
 *
 * There is no such loop here yet. AssistantRun.producerAction and
 * producerActionAt exist on the model and nothing in this tree writes or reads
 * them: no feedback route, no rating control, no consumer in any prompt. This
 * comment used to say the loop "continues to work" and named
 * lib/assistant-feedback.ts, which is the donor's module and not a file here.
 * The closed version of exactly this loop, for a different model, is
 * lib/opportunity-feedback.ts, and it is worth reading before wiring this one.
 *
 * Persistence to ShotList / Location / CastMember happens in the
 * route handler, not here, so this file stays focused on prompting + parsing.
 */
import { generateText, tool } from "ai";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { gateRequestWithJev, JevGateRefusal } from "@/lib/ai/jev-scope-review";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { createLlmTraceId, trackLlmGeneration } from "@/lib/server-analytics";

const MODEL = "anthropic/claude-sonnet-4.6";

// ── Output schemas ──

const draftScriptOutputSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().min(1),
  inferred: z.object({
    pageCount: z.number().int().nonnegative().nullable(),
    runtimeSeconds: z.number().int().nonnegative().nullable(),
    voNeeded: z.boolean(),
    deliverableHints: z.array(z.string()).optional(),
  }),
});
export type DraftScriptOutput = z.infer<typeof draftScriptOutputSchema>;

const extractShotListOutputSchema = z.object({
  scenes: z
    .array(
      z.object({
        sceneNumber: z.string().min(1).max(20),
        description: z.string().min(1),
        shots: z
          .array(
            z.object({
              shotNumber: z.string().min(1).max(20),
              size: z.string().optional(),
              movement: z.string().optional(),
              angle: z.string().optional(),
              lens: z.string().optional(),
              description: z.string().min(1),
              estimatedDuration: z.number().int().positive().optional(),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});
export type ExtractShotListOutput = z.infer<typeof extractShotListOutputSchema>;

const extractLocationsOutputSchema = z.object({
  locations: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        kind: z.enum(["INT", "EXT", "UNKNOWN"]),
        description: z.string().optional(),
        amenities: z.array(z.string()).optional(),
      }),
    )
    .min(0),
});
export type ExtractLocationsOutput = z.infer<typeof extractLocationsOutputSchema>;

const extractTalentOutputSchema = z.object({
  roles: z
    .array(
      z.object({
        roleName: z.string().min(1).max(200),
        speakingRole: z.boolean(),
        description: z.string().optional(),
        approximateAge: z.string().optional(),
      }),
    )
    .min(0),
});
export type ExtractTalentOutput = z.infer<typeof extractTalentOutputSchema>;

const extractVoOutputSchema = z.object({
  voNeeded: z.boolean(),
  sections: z
    .array(
      z.object({
        sceneNumber: z.string().optional(),
        speaker: z.string().optional(),
        text: z.string().min(1),
      }),
    )
    .min(0),
});
export type ExtractVoOutput = z.infer<typeof extractVoOutputSchema>;

// ── Tools (forced tool-call output, matches the assistant-fill pattern) ──

const draftScriptTool = tool({
  description: "Return a drafted production script v1 from a brief.",
  inputSchema: draftScriptOutputSchema,
});

const shotListTool = tool({
  description: "Return a structured shot list extracted from the script body.",
  inputSchema: extractShotListOutputSchema,
});

const locationsTool = tool({
  description: "Return all locations implied by the script.",
  inputSchema: extractLocationsOutputSchema,
});

const talentTool = tool({
  description: "Return all speaking and non-speaking roles in the script.",
  inputSchema: extractTalentOutputSchema,
});

const voTool = tool({
  description: "Return voiceover sections in the script, if any.",
  inputSchema: extractVoOutputSchema,
});

// ── Internal helper: run + log ──

interface RunArgs {
  tenantId: string;
  projectId: string;
  decisionMode: string;
  systemPrompt: string;
  userMessage: string;
  toolName:
    | "draft_script"
    | "extract_shot_list"
    | "extract_locations"
    | "extract_talent"
    | "extract_vo";
}

async function runScriptTool<T>(
  args: RunArgs,
  inputPacket: unknown,
): Promise<{ runId: string; output: T }> {
  const tools = {
    draft_script: draftScriptTool,
    extract_shot_list: shotListTool,
    extract_locations: locationsTool,
    extract_talent: talentTool,
    extract_vo: voTool,
  } as const;

  const traceId = createLlmTraceId("assistant-script");
  const start = Date.now();
  const result = await withModelGatewayRetry(
    () =>
      generateText({
        model: MODEL,
        system: args.systemPrompt,
        messages: [{ role: "user", content: args.userMessage }],
        tools: { [args.toolName]: tools[args.toolName] },
        toolChoice: "required",
        temperature: 0.3,
      }),
    { route: "assistant.script-tool" },
  );
  const latencyMs = Date.now() - start;
  trackLlmGeneration({
    distinctId: args.projectId,
    tenantId: args.tenantId,
    traceId,
    model: MODEL,
    route: "runScriptTool",
    feature: "assistant_script_tool",
    surface: "admin",
    projectId: args.projectId,
    inputTokens: result.usage?.inputTokens ?? undefined,
    outputTokens: result.usage?.outputTokens ?? undefined,
    latencyMs,
    toolCount: result.toolCalls.length,
    extra: { decisionMode: args.decisionMode, toolName: args.toolName },
  });

  const call = result.toolCalls.find((c) => c.toolName === args.toolName);
  if (!call) {
    throw new Error(`Model did not return ${args.toolName}`);
  }

  const run = await prisma.assistantRun.create({
    data: {
      tenantId: args.tenantId,
      projectId: args.projectId,
      decisionMode: args.decisionMode,
      inputPacket: inputPacket as unknown as Prisma.InputJsonValue,
      output: call.input as unknown as Prisma.InputJsonValue,
      tokensIn: result.usage?.inputTokens ?? null,
      tokensOut: result.usage?.outputTokens ?? null,
      latencyMs,
    },
  });

  return { runId: run.id, output: call.input as T };
}

// ── Public API ──

export async function draftScriptFromBrief(
  briefId: string,
): Promise<{ runId: string; output: DraftScriptOutput }> {
  const brief = await prisma.brief.findFirst({
    where: { id: briefId },
    select: {
      id: true,
      tenantId: true,
      projectId: true,
      title: true,
      rawText: true,
      parsedBrief: true,
      projectTypeHint: true,
      /* PE seam: donor Project.title is Project.name (module 3). */ project: { select: { id: true, tenantId: true, name: true, projectType: true } },
    },
  });
  if (!brief || !brief.project) {
    throw new Error("Brief or linked project not found");
  }

  const inputPacket = {
    briefId: brief.id,
    title: brief.title,
    projectType: brief.project.projectType ?? brief.projectTypeHint ?? null,
    rawText: brief.rawText,
    parsedBrief: brief.parsedBrief,
  };

  const gate = await gateRequestWithJev({
    purpose: "draft a video production script from a client brief",
    request: brief.rawText.slice(0, 6000),
    checks: ["off_topic"],
  });
  if (!gate.proceed) {
    throw new JevGateRefusal(gate.message, gate.reason);
  }

  const systemPrompt =
    "You are a commercial production script writer. Given a client brief, draft a complete production script ready for internal review. Use standard commercial script formatting: INT./EXT. location headings, action lines, and CHARACTER: dialogue blocks. Match the project type (commercial, web, social, etc.). Keep it tight. Do not invent client logos, products, or claims that the brief does not support. Return through the draft_script tool.";

  const userMessage = [
    "Brief title:",
    brief.title,
    "",
    "Raw brief text:",
    "```",
    brief.rawText.slice(0, 8000),
    "```",
    "",
    "Parsed brief (deliverables, dates, locations, etc.):",
    "```json",
    JSON.stringify(brief.parsedBrief ?? {}, null, 2).slice(0, 4000),
    "```",
    "",
    "Draft a v1 internal script.",
  ].join("\n");

  return runScriptTool<DraftScriptOutput>(
    {
      tenantId: brief.project.tenantId,
      projectId: brief.project.id,
      decisionMode: "draft_script_from_brief",
      systemPrompt,
      userMessage,
      toolName: "draft_script",
    },
    inputPacket,
  );
}

interface ScriptContext {
  id: string;
  tenantId: string;
  projectId: string;
  version: number;
  title: string;
  content: string;
  // PE seam: donor Project.title is Project.name (module 3).
  project: { name: string; projectType: string | null };
}

async function loadScriptContext(scriptId: string): Promise<ScriptContext> {
  const script = await prisma.script.findFirst({
    where: { id: scriptId },
    select: {
      id: true,
      tenantId: true,
      projectId: true,
      version: true,
      title: true,
      content: true,
      /* PE seam: donor Project.title is Project.name (module 3). */ project: { select: { name: true, projectType: true } },
    },
  });
  if (!script) throw new Error("Script not found");
  if (!script.content || !script.content.trim()) {
    throw new Error("Script has no content to extract from");
  }
  return script as ScriptContext;
}

export async function extractShotListFromScript(
  scriptId: string,
): Promise<{ runId: string; output: ExtractShotListOutput; script: ScriptContext }> {
  const script = await loadScriptContext(scriptId);

  const gate = await gateRequestWithJev({
    purpose: "extract a shot list from a video script",
    request: script.content.slice(0, 6000),
    checks: ["off_topic"],
  });
  if (!gate.proceed) {
    throw new JevGateRefusal(gate.message, gate.reason);
  }

  const systemPrompt =
    "You are a director of photography breaking a commercial script into a structured shot list. For each scene, produce a list of shots with shot number, size (WS, MS, CU, ECU, etc.), movement (static, pan, push, dolly, etc.), angle (eye, low, high, OTS), lens hint, short description, and an estimated duration in seconds. Be exhaustive but realistic. Return through the extract_shot_list tool.";

  const userMessage = [
    `Project: ${script.project.name} (${script.project.projectType ?? "unspecified"})`,
    `Script: ${script.title} (v${script.version})`,
    "",
    "Script body:",
    "```",
    script.content.slice(0, 12000),
    "```",
  ].join("\n");

  const result = await runScriptTool<ExtractShotListOutput>(
    {
      tenantId: script.tenantId,
      projectId: script.projectId,
      decisionMode: "extract_shot_list_from_script",
      systemPrompt,
      userMessage,
      toolName: "extract_shot_list",
    },
    { scriptId: script.id },
  );

  return { ...result, script };
}

export async function extractLocationsFromScript(
  scriptId: string,
): Promise<{ runId: string; output: ExtractLocationsOutput; script: ScriptContext }> {
  const script = await loadScriptContext(scriptId);

  const systemPrompt =
    "You are a location manager reading a commercial script. Extract every distinct location the script implies, with INT or EXT, a short description, and any amenities the script hints at. Do not invent locations the script does not mention. Return through the extract_locations tool.";

  const userMessage = [
    `Script: ${script.title} (v${script.version})`,
    "",
    "Script body:",
    "```",
    script.content.slice(0, 12000),
    "```",
  ].join("\n");

  const result = await runScriptTool<ExtractLocationsOutput>(
    {
      tenantId: script.tenantId,
      projectId: script.projectId,
      decisionMode: "extract_locations_from_script",
      systemPrompt,
      userMessage,
      toolName: "extract_locations",
    },
    { scriptId: script.id },
  );

  return { ...result, script };
}

export async function extractTalentFromScript(
  scriptId: string,
): Promise<{ runId: string; output: ExtractTalentOutput; script: ScriptContext }> {
  const script = await loadScriptContext(scriptId);

  const systemPrompt =
    "You are a casting director reading a commercial script. Extract every distinct character or role the script implies. Mark speaking roles. Note any age cues. Do not invent roles. Return through the extract_talent tool.";

  const userMessage = [
    `Script: ${script.title} (v${script.version})`,
    "",
    "Script body:",
    "```",
    script.content.slice(0, 12000),
    "```",
  ].join("\n");

  const result = await runScriptTool<ExtractTalentOutput>(
    {
      tenantId: script.tenantId,
      projectId: script.projectId,
      decisionMode: "extract_talent_from_script",
      systemPrompt,
      userMessage,
      toolName: "extract_talent",
    },
    { scriptId: script.id },
  );

  return { ...result, script };
}

export async function extractVoFromScript(
  scriptId: string,
): Promise<{ runId: string; output: ExtractVoOutput; script: ScriptContext }> {
  const script = await loadScriptContext(scriptId);

  const systemPrompt =
    "You are reading a commercial script. Identify every voiceover section. A line counts as VO when it is marked V.O., VOICE OVER, or written as narration not tied to an on-camera character. Return through the extract_vo tool.";

  const userMessage = [
    `Script: ${script.title} (v${script.version})`,
    "",
    "Script body:",
    "```",
    script.content.slice(0, 12000),
    "```",
  ].join("\n");

  const result = await runScriptTool<ExtractVoOutput>(
    {
      tenantId: script.tenantId,
      projectId: script.projectId,
      decisionMode: "extract_vo_from_script",
      systemPrompt,
      userMessage,
      toolName: "extract_vo",
    },
    { scriptId: script.id },
  );

  return { ...result, script };
}

export function logScriptToolError(routeLabel: string, error: unknown) {
  logError({ route: routeLabel }, error);
}
