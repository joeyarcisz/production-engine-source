import { operatorStreamErrorMessage } from "@/lib/ai-stream-error";
import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { buildProjectAssistantTools } from "@/lib/project-assistant-tools";
import { buildIntegrationAssistantTools } from "@/lib/integrations/assistant-tools";
import { selectSpecialtyTools } from "@/lib/assistant-specialty";
import {
  formatAggregatesForPrompt,
  formatProposalFeedbackForPrompt,
  loadChatProposalAggregates,
  loadChatProposalFeedback,
} from "@/lib/assistant-chat-feedback";

const MODEL = "anthropic/claude-sonnet-4.6";

function messageText(message: UIMessage): string {
  return (message.parts ?? [])
    .filter(
      (part): part is { type: "text"; text: string } =>
        part.type === "text" &&
        typeof (part as { text?: unknown }).text === "string",
    )
    .map((part) => part.text)
    .join("\n");
}

function voicePrelude(workspaceName: string): string {
  return `You are an assistant inside ${workspaceName}, a professional production operating system. You serve experienced producers and production teams; assume technical fluency.

Voice rules:
- Use the workspace name exactly as supplied. Do not mention another company's name or identity.
- No em dashes. Use commas, periods, or restructure the sentence.
- No emojis unless the producer explicitly asks.
- Numbers over adjectives. Use ISO dates and whole dollars unless a field says cents.
- Prefer action over narration. If a safe internal tool can complete the request, use it.
- Cite the source for rate, paperwork, or workflow claims. Mark inferences as assumptions.
- Never execute an external send, payment, destructive delete, or irreversible action.`;
}

export async function runProjectAssistantChat(
  request: Request,
  projectId: string,
  specialty: "producer" | "cast" | "crew" | "equipment" = "producer",
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const body = (await request.json()) as { messages?: UIMessage[] };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const latestUser = [...messages].reverse().find((message) => message.role === "user");
    const latestUserText = latestUser ? messageText(latestUser).trim() : "";
    if (!latestUserText) {
      return NextResponse.json({ error: "Message cannot be empty" }, { status: 400 });
    }

    const gate = await gateRequestWithJev({
      purpose: "help run a video production project",
      request: latestUserText,
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      return NextResponse.json({ error: gate.message }, { status: 422 });
    }

    const [project, config] = await Promise.all([
      prisma.project.findFirst({
        where: { id: projectId, deletedAt: null },
        include: {
          contact: { select: { id: true, name: true, email: true, phone: true, company: true } },
          projectCrew: { orderBy: { createdAt: "asc" } },
          projectCasts: {
            orderBy: { createdAt: "asc" },
            include: { castMember: { select: { id: true, name: true } } },
          },
          projectEquipments: { orderBy: { createdAt: "asc" } },
          projectLocations: {
            orderBy: { createdAt: "asc" },
            include: { location: true },
          },
          scheduleDays: { orderBy: { date: "asc" }, take: 30 },
          callSheets: { orderBy: { shootDate: "asc" }, take: 30 },
          taskBoard: { include: { tasks: { orderBy: { position: "asc" }, take: 100 } } },
          productionBudgets: { include: { lineItems: true }, take: 1 },
        },
      }),
      prisma.tenantConfig.findFirst({ select: { companyName: true } }),
    ]);
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    await prisma.assistantMessage.create({
      data: { tenantId: auth.tenantId, projectId, role: "user", content: latestUserText },
    });

    const workspaceName = config?.companyName?.trim() || "Production Engine";
    const specialtyInstruction = {
      producer:
        "Act as the project's Assistant Producer. Coordinate scope, crew, cast, equipment, schedule, locations, tasks, paperwork, and budget readiness.",
      cast:
        "Act as the project's casting specialist. Stay focused on the cast roster, role fit, booking status, fees, paperwork, and casting next actions.",
      crew:
        "Act as the project's crew specialist. Stay focused on staffing order, roster gaps, rates, availability, booking status, and crew next actions.",
      equipment:
        "Act as the project's equipment specialist. Stay focused on camera, lighting, grip, sound, rentals, quantities, rates, compatibility, and prep risk.",
    }[specialty];

    // Narrowed to the specialty. Until now every specialist received all 41
    // tools and differed only by one sentence of prompt, which is the panel
    // without the mechanism the panel exists for. See lib/assistant-specialty.ts.
    const tools = selectSpecialtyTools(
      {
        ...buildProjectAssistantTools({
          projectId,
          tenantId: auth.tenantId,
        }),
        ...(await buildIntegrationAssistantTools({ tenantId: auth.tenantId })),
      },
      specialty,
    );

    // What the producer already approved and denied. Both are best-effort: a
    // feedback read that fails must not cost the producer their turn, and an
    // assistant with no memory of the last decision is exactly what it was
    // before this existed. Logged rather than swallowed, so a persistent
    // failure is visible instead of quietly making the model forgetful again.
    const [decisions, aggregates] = await Promise.all([
      loadChatProposalFeedback(projectId, 10).catch((error) => {
        logError({ route: "POST project assistant chat (decisions)", projectId }, error);
        return [];
      }),
      loadChatProposalAggregates().catch((error) => {
        logError({ route: "POST project assistant chat (aggregates)", projectId }, error);
        return [];
      }),
    ]);
    const feedbackBlock =
      formatProposalFeedbackForPrompt(decisions) + formatAggregatesForPrompt(aggregates);

    const startedAt = Date.now();
    const result = streamText({
      model: MODEL,
      system: `${voicePrelude(workspaceName)}\n\n${specialtyInstruction}\n\nCURRENT PROJECT TRUTH:\n${JSON.stringify(project, null, 2)}${feedbackBlock}`,
      messages: await convertToModelMessages(messages),
      tools,
      temperature: 0.3,
      // A tool-first answer needs a bounded continuation to turn results into
      // a producer-facing answer.
      stopWhen: stepCountIs(5),
      // Reserve the fifth step for a producer-facing synthesis. This permits
      // a bounded find, act, verify sequence without ending on another tool.
      prepareStep: ({ steps }) =>
        steps.length >= 4 ? { toolChoice: "none" } : undefined,
      onError: ({ error }) =>
        logError({ route: "POST project assistant chat", projectId, specialty }, error),
      onFinish: async ({ text, totalUsage, steps }) => {
        const toolCalls = steps.flatMap((step) =>
          (step.toolCalls ?? []).flatMap((call) =>
            call ? [{ id: call.toolCallId, toolName: call.toolName, args: call.input }] : [],
          ),
        );
        const toolResults = steps.flatMap((step) =>
          (step.toolResults ?? []).flatMap((result) =>
            result
              ? [{
                  toolCallId: result.toolCallId,
                  toolName: result.toolName,
                  result: result.output,
                }]
              : [],
          ),
        );
        await prisma.assistantMessage.create({
          data: {
            tenantId: auth.tenantId,
            projectId,
            role: "assistant",
            content: text || "",
            toolCalls: toolCalls.length
              ? (JSON.parse(JSON.stringify(toolCalls)) as Prisma.InputJsonValue)
              : undefined,
            toolResults: toolResults.length
              ? (JSON.parse(JSON.stringify(toolResults)) as Prisma.InputJsonValue)
              : undefined,
            tokensIn: totalUsage.inputTokens ?? null,
            tokensOut: totalUsage.outputTokens ?? null,
            latencyMs: Date.now() - startedAt,
            model: MODEL,
          },
        });
      },
    });

    return result.toUIMessageStreamResponse({ onError: operatorStreamErrorMessage });
  } catch (error) {
    logError({ route: "POST project assistant chat", projectId, specialty }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
