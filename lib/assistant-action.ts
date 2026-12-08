import { generateText } from "ai";
import { z } from "zod";

import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import { prisma } from "@/lib/prisma";

export interface ActionRecipient {
  entityType: "crew" | "contact" | "vendor" | "internal";
  id: string | null;
  name: string;
  email: string | null;
  role: string | null;
}

export interface ActionDraft {
  subject: string;
  body: string;
  format: "email" | "slack" | "note";
  audience: "internal" | "external";
}

export interface ActionDraftResult {
  actionIndex: number;
  actionTitle: string;
  actionType: string;
  draftable: boolean;
  reasonIfNotDraftable?: string;
  recipients: ActionRecipient[];
  draft: ActionDraft | null;
}

export class ActionError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface DecisionShape {
  next_actions?: Array<{
    title: string;
    action_type: string;
    owner_role?: string;
    priority?: string;
    reason?: string;
    required_inputs?: string[];
  }>;
  contacts_to_reach?: Array<{
    entity_type: string;
    contact_id?: string;
    display_name: string;
    role?: string;
    reason?: string;
  }>;
  vendor_matches?: Array<{
    vendor_id?: string;
    display_name: string;
    service_lane?: string;
    reason?: string;
  }>;
}

const draftSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  format: z.enum(["email", "slack", "note"]),
  audience: z.enum(["internal", "external"]),
});

export type ActionDraftGenerator = (request: {
  system: string;
  prompt: string;
}) => Promise<ActionDraft>;

async function defaultDraftGenerator({
  system,
  prompt,
}: {
  system: string;
  prompt: string;
}): Promise<ActionDraft> {
  const result = await generateText({
    model: "anthropic/claude-sonnet-4.6",
    system,
    messages: [{ role: "user", content: prompt }],
    tools: {
      draft_message: {
        description: "Return the single concrete message for this next action.",
        inputSchema: draftSchema,
      },
    },
    toolChoice: "required",
    temperature: 0.25,
  });
  const toolCall = result.toolCalls.find(
    (candidate) => candidate.toolName === "draft_message",
  );
  if (!toolCall) {
    throw new ActionError("Model did not return a drafted message", 502);
  }
  const parsed = draftSchema.safeParse(toolCall.input);
  if (parsed.success) return parsed.data;
  return {
    subject: "Draft",
    body: String(
      (toolCall.input as Record<string, unknown>).body ?? "Draft unavailable.",
    ),
    format: "note",
    audience: "internal",
  };
}

async function resolveRecipients(
  output: DecisionShape,
  actionType: string,
  internalRecipient: { name: string; email: string },
): Promise<ActionRecipient[]> {
  if (actionType === "source_vendor") {
    const vendorIds = (output.vendor_matches ?? [])
      .map((vendor) => vendor.vendor_id)
      .filter((id): id is string => Boolean(id));
    if (vendorIds.length === 0) return [];
    const vendors = await prisma.vendor.findMany({
      where: { id: { in: vendorIds } },
      select: { id: true, name: true, email: true, serviceLanePrimary: true },
    });
    return vendors.map((vendor) => ({
      entityType: "vendor" as const,
      id: vendor.id,
      name: vendor.name,
      email: vendor.email,
      role: vendor.serviceLanePrimary,
    }));
  }

  if (
    actionType === "source_crew" ||
    actionType === "book_crew" ||
    actionType === "source_talent" ||
    actionType === "contact_client"
  ) {
    const contacts = output.contacts_to_reach ?? [];
    const crewIds = contacts
      .filter((contact) => contact.entity_type === "crew")
      .map((contact) => contact.contact_id)
      .filter((id): id is string => Boolean(id));
    const clientIds = contacts
      .filter((contact) => contact.entity_type === "client")
      .map((contact) => contact.contact_id)
      .filter((id): id is string => Boolean(id));
    const [crew, clients] = await Promise.all([
      crewIds.length
        ? prisma.crewMember.findMany({
            where: { id: { in: crewIds } },
            select: { id: true, name: true, email: true, role: true },
          })
        : Promise.resolve([]),
      clientIds.length
        ? prisma.contact.findMany({
            where: { id: { in: clientIds } },
            select: { id: true, name: true, email: true, company: true },
          })
        : Promise.resolve([]),
    ]);
    return [
      ...crew.map((member) => ({
        entityType: "crew" as const,
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
      })),
      ...clients.map((contact) => ({
        entityType: "contact" as const,
        id: contact.id,
        name: contact.name,
        email: contact.email,
        role: contact.company,
      })),
    ];
  }

  if (actionType === "request_approval") {
    return [
      {
        entityType: "internal",
        id: null,
        name: internalRecipient.name,
        email: internalRecipient.email,
        role: "Producer",
      },
    ];
  }

  return [];
}

function systemPrompt(workspaceName: string) {
  return `You draft short, high-signal messages on behalf of a commercial production producer at ${workspaceName}. You are not writing a full decision document, just one concrete message tied to one specific next action the producer is about to dispatch.

Voice:
- Terse, professional, warm. No fluff.
- No em dashes. Use commas or restructure.
- No emojis.
- Use the workspace name exactly as supplied.
- Be specific about the project, dates, and ask.

Format:
- Email: include a short specific subject. Open with a one-line greeting and end with "[Producer Name] · ${workspaceName}".
- Slack: no subject, plain text, three sentences maximum, direct ask at the end.
- Note: no greeting or sign-off.

State the project, the ask, and what the recipient needs to reply with. Include required inputs. Give a response window when relevant. Do not promise rates, bookings, or contract terms.`;
}

export async function draftActionMessage(
  params: {
    projectId: string;
    runId: string;
    actionIndex: number;
    internalRecipient: { name: string; email: string };
  },
  generate: ActionDraftGenerator = defaultDraftGenerator,
): Promise<ActionDraftResult> {
  const run = await prisma.assistantRun.findFirst({
    where: { id: params.runId },
    select: {
      id: true,
      projectId: true,
      output: true,
      project: {
        select: {
          id: true,
          name: true,
          clientName: true,
          startDate: true,
          endDate: true,
          shootLocation: true,
          description: true,
        },
      },
    },
  });
  if (!run) throw new ActionError("AssistantRun not found", 404);
  if (run.projectId !== params.projectId) {
    throw new ActionError("Run does not belong to this project", 403);
  }

  const output = run.output as unknown as DecisionShape;
  const action = (output.next_actions ?? [])[params.actionIndex];
  if (!action) throw new ActionError("Next action index out of range", 404);

  const [recipients, config] = await Promise.all([
    resolveRecipients(output, action.action_type, params.internalRecipient),
    prisma.tenantConfig.findFirst({ select: { companyName: true } }),
  ]);
  const workspaceName = config?.companyName.trim() || "Production Engine";

  const gate = await gateRequestWithJev({
    purpose: "draft an outreach message for a project's next action from the project brief",
    request: (run.project.description ?? "").slice(0, 6000),
    // Off-topic only: a short stored description must not block drafting an
    // outreach message the action itself drives.
    checks: ["off_topic"],
  });
  if (!gate.proceed) {
    throw new ActionError(gate.message, 422);
  }

  const prompt = [
    `Project: ${run.project.name}${run.project.clientName ? ` (${run.project.clientName})` : ""}`,
    run.project.shootLocation ? `Location: ${run.project.shootLocation}` : null,
    run.project.startDate
      ? `Shoot dates: ${run.project.startDate.toISOString().slice(0, 10)}${run.project.endDate ? ` to ${run.project.endDate.toISOString().slice(0, 10)}` : ""}`
      : null,
    run.project.description
      ? `Brief: ${run.project.description.slice(0, 600)}`
      : null,
    "",
    "Next action to execute:",
    `  title: ${action.title}`,
    `  action_type: ${action.action_type}`,
    action.owner_role ? `  owner_role: ${action.owner_role}` : null,
    action.priority ? `  priority: ${action.priority}` : null,
    action.reason ? `  reason: ${action.reason}` : null,
    action.required_inputs?.length
      ? `  required_inputs:\n    - ${action.required_inputs.join("\n    - ")}`
      : null,
    "",
    recipients.length
      ? `Recipients:\n${recipients
          .map(
            (recipient) =>
              `  - ${recipient.name}${recipient.role ? ` (${recipient.role})` : ""}${recipient.email ? ` <${recipient.email}>` : " [no email on file]"}`,
          )
          .join("\n")}`
      : "Recipients: none resolved. Draft an internal note instead.",
    "",
    "Draft the message now.",
  ]
    .filter((line) => line !== null)
    .join("\n");
  const draft = await generate({ system: systemPrompt(workspaceName), prompt });

  return {
    actionIndex: params.actionIndex,
    actionTitle: action.title,
    actionType: action.action_type,
    draftable: true,
    recipients,
    draft,
  };
}
