import { tool } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
// Tool arguments are NOT trusted internal values: the model produces them from
// the user's chat text and they arrive over HTTP via lib/project-assistant-chat.
// Every relation FK below is validated inside the caller's tenant first.
import { assertRelationTenantOrThrow as ownRelationId } from "@/lib/admin-auth";
import { buildAdminInventoryWhere } from "@/lib/admin-inventory-scope";
import { findRoutes, classifyRoute } from "@/lib/api-route-catalog";
import { runProjectCommandAudit } from "@/lib/production-intelligence/run-project-command-audit";
import { syncProjectCrewPaymentCost } from "@/lib/crew-payment-cost";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import { emitProjectUpdated, emitScheduleDay } from "@/lib/api-v1/webhook-payloads";

export interface ProjectAssistantToolContext {
  projectId: string;
  tenantId: string;
}

const nullableText = z.string().nullable().optional();
const cents = z.number().int().nonnegative().nullable().optional();

/**
 * The one shape a gated tool may return, and the reason this helper exists.
 *
 * These tools returned `{ ok: false, requiresApproval: true, toolName, input }`.
 * Every reader of that result requires `__requiresApproval`, with two
 * underscores:
 *
 *   components/admin/assistant-chat/proposal.ts:76   readProposal
 *   components/admin/assistant-chat/message-history.ts:308
 *   app/api/production/projects/[id]/chat/proposals/[toolCallId]/approve
 *   app/api/production/projects/[id]/chat/proposals/[toolCallId]/deny
 *
 * Nothing in the repository ever produced that key. So readProposal returned
 * null for every proposal a tool ever made, ApprovalCard never rendered, the
 * proposal never entered thread history, and both decision routes answered
 * 409 "This tool call did not request approval" to a request no button could
 * send anyway. A producer who asked the assistant to remove a crew member got
 * a failed tool result and no card, and lib/assistant-approval-executors.ts,
 * six executors of real work, was unreachable.
 *
 * `proposedPayload` is what the approve route hands the executor
 * (`proposal.proposedPayload ?? call.args`), so it is written in the
 * EXECUTOR's contract, not the tool's input shape. Those two disagree for
 * every removal: the tools take `projectCrewId` / `projectEquipmentId` and
 * removeRowSchema takes `{ id }`, so falling through to `call.args` would
 * have thrown on approval even once a card existed.
 *
 * `ok: false` stays. It is how the model knows the action has not happened
 * yet, which the voice prelude relies on when it says not to retry.
 */
function gatedProposal(input: {
  toolName: string;
  actionClass: string;
  summary: string;
  proposedPayload: unknown;
  reasoning?: {
    whyNow?: string;
    risk?: "low" | "medium" | "high";
    evidence?: string[];
    affectedRecords?: string[];
    rollbackHint?: string;
    followUp?: string;
  };
}) {
  return {
    ok: false as const,
    __requiresApproval: true as const,
    toolName: input.toolName,
    actionClass: input.actionClass,
    summary: input.summary,
    proposedPayload: input.proposedPayload,
    ...(input.reasoning ? { reasoning: input.reasoning } : {}),
  };
}

function isoDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid date: ${value}`);
  return parsed;
}

/*
 * The nine knowledge tools that used to live here are gone.
 *
 * `route_kb_query`, `search_kb`, `search_rates`, `search_production_rates`,
 * `production_rates_graph_expand`, `multi_kb_search`, `fetch_related_chunks`,
 * `fetch_moc` and `recent_vault_changes` were nine aliases for one helper,
 * each with a description promising something different and none of them doing
 * it. `production_rates_graph_expand` expanded no graph; `fetch_moc` returned
 * no map of content; `recent_vault_changes` had no notion of recency.
 *
 * All nine called getEstimatorContext with `includePrivate: true` and a
 * `privateTenantId`, which is precisely the pair that function throws on: no
 * tenant-keyed private store exists (lib/estimator-kb.ts). The call was
 * wrapped in `.catch(() => "")`, so every one of them returned an empty
 * context and an empty source list, silently, on every call.
 *
 * That is worse than having no knowledge tool. A missing tool makes the model
 * say it cannot look something up. A tool that answers "here is your context:
 * nothing" makes it fill the gap from its own weights, which for rates is the
 * confabulation this product exists to replace. They are removed rather than
 * repaired because the store they would read does not exist; when a curated
 * tenant corpus is installed, one honest tool goes back, not nine.
 */

async function getOrCreateTaskBoard(ctx: ProjectAssistantToolContext) {
  const existing = await prisma.taskBoard.findFirst({
    where: { projectId: ctx.projectId },
  });
  if (existing) return existing;
  return prisma.taskBoard.create({
    data: { tenantId: ctx.tenantId, projectId: ctx.projectId },
  });
}

async function createProjectTask(
  ctx: ProjectAssistantToolContext,
  input: {
    title: string;
    description?: string | null;
    dueDate?: string | null;
    priority?: string;
    department?: string | null;
  },
) {
  const board = await getOrCreateTaskBoard(ctx);
  const last = await prisma.task.findFirst({
    where: { boardId: board.id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return prisma.task.create({
    data: {
      tenantId: ctx.tenantId,
      boardId: board.id,
      title: input.title,
      description: input.description ?? null,
      dueDate: isoDate(input.dueDate),
      priority: input.priority ?? "medium",
      department: input.department ?? null,
      position: (last?.position ?? -1) + 1,
    },
    select: { id: true, title: true, status: true, dueDate: true },
  });
}

export function buildProjectAssistantTools(ctx: ProjectAssistantToolContext) {
  const taskSchema = z.object({
    title: z.string().min(1),
    description: nullableText,
    dueDate: nullableText,
    priority: z.string().optional(),
    department: nullableText,
  });

  return {
    get_project_snapshot: tool({
      description: "Read the current project roster, schedule, locations, tasks, and budget.",
      inputSchema: z.object({}),
      execute: async () =>
        prisma.project.findFirst({
          where: { id: ctx.projectId, deletedAt: null },
          include: {
            contact: { select: { id: true, name: true, email: true, phone: true, company: true } },
            projectCrew: { orderBy: { createdAt: "asc" } },
            projectCasts: { include: { castMember: { select: { id: true, name: true } } } },
            projectEquipments: { orderBy: { createdAt: "asc" } },
            projectLocations: { include: { location: true } },
            scheduleDays: { orderBy: { date: "asc" }, take: 30 },
            callSheets: { orderBy: { shootDate: "asc" }, take: 30 },
            taskBoard: { include: { tasks: { orderBy: { position: "asc" }, take: 100 } } },
            productionBudgets: { include: { lineItems: true }, take: 1 },
          },
        }),
    }),

    find_open_items: tool({
      description: "Find unresolved tasks, holds, permits, and project readiness items.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
      execute: async ({ limit = 50 }) => {
        const board = await prisma.taskBoard.findFirst({ where: { projectId: ctx.projectId } });
        const [tasks, holds, permits] = await Promise.all([
          board
            ? prisma.task.findMany({
                where: { boardId: board.id, status: { not: "Done" } },
                orderBy: [{ isCritical: "desc" }, { dueDate: "asc" }],
                take: limit,
              })
            : [],
          prisma.hold.findMany({ where: { projectId: ctx.projectId }, take: limit }),
          prisma.permit.findMany({ where: { projectId: ctx.projectId }, take: limit }),
        ]);
        return { tasks, holds, permits };
      },
    }),

    find_similar_past_projects: tool({
      description: "Find comparable projects in the workspace.",
      inputSchema: z.object({ query: z.string().optional(), limit: z.number().int().min(1).max(20).optional() }),
      execute: async ({ query, limit = 8 }) => {
        const current = await prisma.project.findFirst({
          where: { id: ctx.projectId },
          select: { projectType: true, agency: true },
        });
        return prisma.project.findMany({
          where: {
            id: { not: ctx.projectId },
            deletedAt: null,
            OR: [
              ...(query ? [{ name: { contains: query, mode: "insensitive" as const } }] : []),
              ...(current?.projectType ? [{ projectType: current.projectType }] : []),
              ...(current?.agency ? [{ agency: current.agency }] : []),
            ],
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          select: { id: true, name: true, status: true, projectType: true, agency: true, startDate: true },
        });
      },
    }),

    get_recent_activity: tool({
      description: "Read recent activity connected to this project.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
      execute: async ({ limit = 30 }) =>
        prisma.activity.findMany({
          where: { projectId: ctx.projectId },
          orderBy: { createdAt: "desc" },
          take: limit,
        }),
    }),

    check_crew_availability: tool({
      description: "Check crew conflicts across project schedule days for a date range.",
      inputSchema: z.object({
        startDate: z.string(),
        endDate: z.string(),
        crewMemberIds: z.array(z.string()).optional(),
        role: z.string().optional(),
      }),
      execute: async ({ startDate, endDate, crewMemberIds, role }) => {
        const start = new Date(startDate);
        const end = new Date(endDate);
        return prisma.scheduleCrewAssignment.findMany({
          where: {
            ...(crewMemberIds?.length ? { crewMemberId: { in: crewMemberIds } } : {}),
            ...(role ? { role: { contains: role, mode: "insensitive" } } : {}),
            scheduleDay: {
              projectId: { not: ctx.projectId },
              date: { gte: start, lte: end },
            },
          },
          include: {
            crewMember: { select: { id: true, name: true, role: true } },
            scheduleDay: { select: { id: true, date: true, project: { select: { id: true, name: true } } } },
          },
          take: 100,
        });
      },
    }),

    search_crew_directory: tool({
      description: "Search the workspace crew directory.",
      inputSchema: z.object({ query: z.string().optional(), role: z.string().optional(), limit: z.number().int().max(50).optional() }),
      execute: async ({ query, role, limit = 20 }) =>
        prisma.crewMember.findMany({
          where: {
            deletedAt: null,
            ...(role ? { role: { contains: role, mode: "insensitive" } } : {}),
            ...(query
              ? {
                  OR: [
                    { name: { contains: query, mode: "insensitive" } },
                    { role: { contains: query, mode: "insensitive" } },
                    { city: { contains: query, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
          orderBy: [{ rating: "desc" }, { name: "asc" }],
          take: limit,
          select: { id: true, name: true, role: true, email: true, phone: true, city: true, state: true, dayRateCents: true, kitFeeCents: true },
        }),
    }),

    find_talent: tool({
      description: "Search the cast and talent directory.",
      inputSchema: z.object({ query: z.string().optional(), city: z.string().optional(), limit: z.number().int().max(50).optional() }),
      execute: async ({ query, city, limit = 20 }) =>
        prisma.castMember.findMany({
          where: {
            deletedAt: null,
            ...(city ? { city: { contains: city, mode: "insensitive" } } : {}),
            ...(query
              ? { OR: [{ name: { contains: query, mode: "insensitive" } }, { tags: { contains: query, mode: "insensitive" } }, { contentNiche: { contains: query, mode: "insensitive" } }] }
              : {}),
          },
          orderBy: [{ rating: "desc" }, { name: "asc" }],
          take: limit,
          select: { id: true, name: true, city: true, state: true, tags: true, contentNiche: true, unionStatus: true, photoUrl: true },
        }),
    }),

    find_project_locations: tool({
      description: "Search enabled workspace locations that fit the project.",
      inputSchema: z.object({ query: z.string().optional(), city: z.string().optional(), state: z.string().optional(), limit: z.number().int().max(50).optional() }),
      execute: async ({ query, city, state, limit = 20 }) =>
        prisma.location.findMany({
          where: {
            isEnabled: true,
            ...(city ? { city: { contains: city, mode: "insensitive" } } : {}),
            ...(state ? { state: { equals: state, mode: "insensitive" } } : {}),
            ...(query ? { OR: [{ name: { contains: query, mode: "insensitive" } }, { description: { contains: query, mode: "insensitive" } }, { amenities: { string_contains: query } }] } : {}),
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          select: { id: true, name: true, address: true, city: true, state: true, description: true, dayRateCents: true, status: true },
        }),
    }),

    find_persons: tool({
      description: "Search the unified people directory.",
      inputSchema: z.object({ query: z.string().min(1), limit: z.number().int().max(50).optional() }),
      execute: async ({ query, limit = 20 }) =>
        prisma.person.findMany({
          where: {
            deletedAt: null,
            OR: [
              { displayName: { contains: query, mode: "insensitive" } },
              { primaryEmail: { contains: query, mode: "insensitive" } },
              { phoneMobile: { contains: query, mode: "insensitive" } },
              { phoneOffice: { contains: query, mode: "insensitive" } },
            ],
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          select: { id: true, displayName: true, primaryEmail: true, phoneMobile: true, phoneOffice: true, isVendor: true, isOwnStaff: true },
        }),
    }),

    get_person_detail: tool({
      description: "Read a person and their contact, crew, cast, rate, and follow-up projections.",
      inputSchema: z.object({ personId: z.string() }),
      execute: async ({ personId }) =>
        prisma.person.findFirst({
          where: { id: personId, deletedAt: null },
          include: {
            contacts: { where: { deletedAt: null }, take: 5 },
            crewMembers: { where: { deletedAt: null }, take: 10 },
            castMembers: { where: { deletedAt: null }, take: 10 },
            rateCards: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20 },
            followUps: { where: { deletedAt: null }, orderBy: { dueAt: "asc" }, take: 20 },
          },
        }),
    }),


    update_project_fields: tool({
      description: "Update reversible project planning fields.",
      inputSchema: z.object({
        name: z.string().optional(),
        description: nullableText,
        deliverableNotes: nullableText,
        notes: nullableText,
        agency: nullableText,
        projectType: nullableText,
        shootLocation: nullableText,
        director: nullableText,
        producer: nullableText,
        poNumber: nullableText,
        startDate: nullableText,
        endDate: nullableText,
      }),
      execute: async ({ startDate, endDate, ...fields }) => {
        const updated = await prisma.$transaction(async (tx) => {
          const result = await tx.project.updateMany({
            where: { id: ctx.projectId },
            data: {
              ...fields,
              ...(startDate !== undefined ? { startDate: isoDate(startDate) } : {}),
              ...(endDate !== undefined ? { endDate: isoDate(endDate) } : {}),
            },
          });
          if (result.count === 1) await emitProjectUpdated(tx, ctx.projectId);
          return result;
        });
        return { ok: updated.count === 1, changed: Object.keys({ ...fields, startDate, endDate }).filter((key) => (fields as Record<string, unknown>)[key] !== undefined || key === "startDate" || key === "endDate") };
      },
    }),

    add_budget_line_items: tool({
      description: "Add cents-native AICP budget line items to the project budget.",
      inputSchema: z.object({
        items: z.array(z.object({
          category: z.string().min(1),
          description: z.string().min(1),
          unitRateCents: z.number().int().nonnegative(),
          quantity: z.number().positive().optional(),
          days: z.number().positive().optional(),
          rateType: z.enum(["DAY", "HOUR", "FLAT", "PER_MILE", "WEEKLY"]).optional(),
          notes: nullableText,
        })).min(1),
      }),
      execute: async ({ items }) => {
        let budget = await prisma.projectBudget.findFirst({ where: { projectId: ctx.projectId } });
        if (!budget) budget = await prisma.projectBudget.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId } });
        const last = await prisma.budgetLineItem.findFirst({ where: { budgetId: budget.id }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
        const created = [];
        for (const [index, item] of items.entries()) {
          created.push(await prisma.budgetLineItem.create({
            data: {
              tenantId: ctx.tenantId,
              budgetId: budget.id,
              category: item.category,
              description: item.description,
              unitRateCents: item.unitRateCents,
              quantity: item.quantity ?? 1,
              days: item.days ?? 1,
              rateType: item.rateType ?? "DAY",
              notes: item.notes ?? null,
              sortOrder: (last?.sortOrder ?? -1) + index + 1,
            },
          }));
        }
        return { ok: true, budgetId: budget.id, items: created };
      },
    }),

    add_crew_member: tool({
      description: "Add a crew member to the project roster.",
      inputSchema: z.object({ crewMemberId: z.string().optional(), name: z.string(), role: z.string(), dayRateCents: cents, kitFeeCents: cents, notes: nullableText }),
      execute: async (input) =>
        prisma.projectCrew.create({
          data: { tenantId: ctx.tenantId, projectId: ctx.projectId, crewMemberId: await ownRelationId(prisma.crewMember, input.crewMemberId, "Crew member"), name: input.name, role: input.role, dayRateCents: input.dayRateCents ?? null, kitFeeCents: input.kitFeeCents ?? null, notes: input.notes ?? null },
        }),
    }),

    update_crew_member: tool({
      description: "Update a project crew roster row.",
      inputSchema: z.object({ projectCrewId: z.string(), name: z.string().optional(), role: z.string().optional(), dayRateCents: cents, kitFeeCents: cents, notes: nullableText, bookingStatus: z.enum(["suggested", "held", "booked", "cancelled", "paid"]).optional() }),
      execute: async ({ projectCrewId, ...data }) => {
        const updated = await prisma.projectCrew.updateMany({ where: { id: projectCrewId, projectId: ctx.projectId }, data });
        // Same reason the crew PATCH route does this: bookingStatus "paid" is
        // a cost, and Costs So Far reads the ledger, not the roster.
        if (updated.count === 1) await syncProjectCrewPaymentCost(projectCrewId);
        return { ok: updated.count === 1 };
      },
    }),

    remove_crew_member: tool({
      description: "Propose removing a project crew row. Requires producer approval.",
      inputSchema: z.object({ projectCrewId: z.string(), reason: z.string().optional() }),
      execute: async ({ projectCrewId, reason }) =>
        gatedProposal({
          toolName: "remove_crew_member",
          actionClass: "destructive_or_sensitive",
          summary: `Remove crew row ${projectCrewId} from this project.`,
          // removeRowSchema takes { id }, not { projectCrewId }.
          proposedPayload: { id: projectCrewId },
          reasoning: {
            risk: "medium",
            affectedRecords: [`ProjectCrew ${projectCrewId}`],
            rollbackHint: "Add the crew member back from the project's Crew tab.",
            ...(reason ? { whyNow: reason } : {}),
          },
        }),
    }),

    add_equipment: tool({
      description: "Add an equipment item to the project.",
      inputSchema: z.object({ gearItemId: z.string().optional(), name: z.string(), category: nullableText, quantity: z.number().int().positive().optional(), dailyRateCents: cents, notes: nullableText }),
      execute: async (input) =>
        prisma.projectEquipment.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, gearItemId: await ownRelationId(prisma.gearItem, input.gearItemId, "Gear item"), name: input.name, category: input.category ?? null, quantity: input.quantity ?? 1, dailyRateCents: input.dailyRateCents ?? null, notes: input.notes ?? null } }),
    }),

    update_equipment: tool({
      description: "Update a project equipment row.",
      inputSchema: z.object({ projectEquipmentId: z.string(), name: z.string().optional(), category: nullableText, quantity: z.number().int().positive().optional(), dailyRateCents: cents, notes: nullableText }),
      execute: async ({ projectEquipmentId, ...data }) => {
        const updated = await prisma.projectEquipment.updateMany({ where: { id: projectEquipmentId, projectId: ctx.projectId }, data });
        return { ok: updated.count === 1 };
      },
    }),

    remove_equipment: tool({
      description: "Propose removing project equipment. Requires producer approval.",
      inputSchema: z.object({ projectEquipmentId: z.string(), reason: z.string().optional() }),
      execute: async ({ projectEquipmentId, reason }) =>
        gatedProposal({
          toolName: "remove_equipment",
          actionClass: "destructive_or_sensitive",
          summary: `Remove equipment row ${projectEquipmentId} from this project.`,
          proposedPayload: { id: projectEquipmentId },
          reasoning: {
            risk: "medium",
            affectedRecords: [`ProjectEquipment ${projectEquipmentId}`],
            rollbackHint: "Add the item back from the project's Equipment tab.",
            ...(reason ? { whyNow: reason } : {}),
          },
        }),
    }),

    update_primary_contact: tool({
      description: "Set the project's primary contact.",
      inputSchema: z.object({ contactId: z.string().nullable() }),
      execute: async ({ contactId }) => {
        if (contactId) {
          const contact = await prisma.contact.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } });
          if (!contact) throw new Error("Contact not found");
        }
        const updated = await prisma.$transaction(async (tx) => {
          const result = await tx.project.updateMany({ where: { id: ctx.projectId }, data: { contactId } });
          if (result.count === 1) await emitProjectUpdated(tx, ctx.projectId);
          return result;
        });
        return { ok: updated.count === 1, contactId };
      },
    }),

    log_note: tool({
      description: "Log an internal project note.",
      inputSchema: z.object({ note: z.string().min(1) }),
      execute: async ({ note }) =>
        prisma.activity.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, type: "note", action: "assistant.log_note", description: note } }),
    }),

    record_client_scope_response: tool({
      description: "Record a client's scope response as project activity.",
      inputSchema: z.object({ response: z.string().min(1), source: z.string().optional() }),
      execute: async ({ response, source }) =>
        prisma.activity.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, type: "updated", action: "assistant.record_client_scope_response", description: response, metadata: { source: source ?? "assistant" } } }),
    }),

    create_shot_list: tool({
      description: "Create a project shot list.",
      inputSchema: z.object({ title: z.string().min(1), description: nullableText, scheduleDayId: z.string().nullable().optional(), locationId: z.string().nullable().optional() }),
      execute: async (input) =>
        prisma.shotList.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, title: input.title, description: input.description ?? null, scheduleDayId: await ownRelationId(prisma.scheduleDay, input.scheduleDayId, "Schedule day"), locationId: await ownRelationId(prisma.location, input.locationId, "Location") } }),
    }),

    create_task: tool({
      description: "Create an internal project task.",
      inputSchema: taskSchema,
      execute: async (input) => ({ ok: true, task: await createProjectTask(ctx, input) }),
    }),

    add_project_task: tool({
      description: "Create an internal project task.",
      inputSchema: taskSchema,
      execute: async (input) => ({ ok: true, task: await createProjectTask(ctx, input) }),
    }),

    create_schedule_day: tool({
      description: "Create a project schedule day.",
      inputSchema: z.object({ date: z.string(), startTime: z.string(), wrapTime: nullableText, label: nullableText, locationName: nullableText, locationAddress: nullableText, locationId: nullableText, notes: nullableText }),
      execute: async (input) => {
        const locationId = await ownRelationId(prisma.location, input.locationId, "Location");
        // schedule_day_created rides in the same transaction as the day.
        return prisma.$transaction(async (tx) => {
          const day = await tx.scheduleDay.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, date: new Date(input.date), startTime: input.startTime, wrapTime: input.wrapTime ?? null, label: input.label ?? null, locationName: input.locationName ?? null, locationAddress: input.locationAddress ?? null, locationId, notes: input.notes ?? null } });
          await emitScheduleDay(tx, "schedule_day_created", day.id);
          return day;
        });
      },
    }),

    update_schedule_day: tool({
      description: "Update a project schedule day.",
      inputSchema: z.object({ scheduleDayId: z.string(), date: z.string().optional(), startTime: z.string().optional(), wrapTime: nullableText, label: nullableText, locationName: nullableText, locationAddress: nullableText, locationId: nullableText, notes: nullableText }),
      // `locationId` is destructured OUT of the rest so it cannot ride the
      // spread into `data:` unvalidated, the update twin of create_schedule_day.
      execute: async ({ scheduleDayId, date, locationId, ...data }) => {
        const ownLocation = locationId === undefined ? {} : { locationId: await ownRelationId(prisma.location, locationId, "Location") };
        const updated = await prisma.$transaction(async (tx) => {
          const result = await tx.scheduleDay.updateMany({ where: { id: scheduleDayId, projectId: ctx.projectId }, data: { ...data, ...ownLocation, ...(date ? { date: new Date(date) } : {}) } });
          if (result.count === 1) await emitScheduleDay(tx, "schedule_day_updated", scheduleDayId);
          return result;
        });
        return { ok: updated.count === 1 };
      },
    }),

    create_call_sheet: tool({
      description: "Create a draft call sheet.",
      inputSchema: z.object({ shootDate: z.string(), callTime: z.string(), wrapTime: nullableText, scheduleDayId: z.string().nullable().optional(), locationName: nullableText, locationAddress: nullableText, locationId: nullableText, generalNotes: nullableText }),
      execute: async (input) =>
        prisma.callSheet.create({ data: { tenantId: ctx.tenantId, projectId: ctx.projectId, shootDate: new Date(input.shootDate), callTime: input.callTime, wrapTime: input.wrapTime ?? null, scheduleDayId: await ownRelationId(prisma.scheduleDay, input.scheduleDayId, "Schedule day"), locationName: input.locationName ?? null, locationAddress: input.locationAddress ?? null, locationId: await ownRelationId(prisma.location, input.locationId, "Location"), generalNotes: input.generalNotes ?? null } }),
    }),

    update_call_sheet: tool({
      description: "Update a draft call sheet.",
      inputSchema: z.object({ callSheetId: z.string(), shootDate: z.string().optional(), callTime: z.string().optional(), wrapTime: nullableText, locationName: nullableText, locationAddress: nullableText, locationId: nullableText, generalNotes: nullableText }),
      // Same shape as update_schedule_day: pull the FK out of the rest binding.
      execute: async ({ callSheetId, shootDate, locationId, ...data }) => {
        const updated = await prisma.callSheet.updateMany({ where: { id: callSheetId, projectId: ctx.projectId }, data: { ...data, ...(locationId === undefined ? {} : { locationId: await ownRelationId(prisma.location, locationId, "Location") }), ...(shootDate ? { shootDate: new Date(shootDate) } : {}) } });
        return { ok: updated.count === 1 };
      },
    }),

    link_project_location: tool({
      description: "Link an existing location to the project.",
      inputSchema: z.object({ locationId: z.string(), role: nullableText, notes: nullableText }),
      execute: async ({ locationId, role, notes }) =>
        prisma.projectLocation.upsert({
          where: { tenantId_projectId_locationId: { tenantId: ctx.tenantId, projectId: ctx.projectId, locationId } },
          create: { tenantId: ctx.tenantId, projectId: ctx.projectId, locationId, role: role ?? null, notes: notes ?? null },
          update: { role: role ?? undefined, notes: notes ?? undefined },
        }),
    }),

    resolve_emergency_hospital: tool({
      description:
        "Propose a provider-backed emergency hospital lookup for this project. The address comes from the project's linked location, or its shoot location. Requires a configured provider and producer approval.",
      // No `address` input. The tool accepted one and the executor never read
      // it: resolveEmergencyHospital derives the address from the project's
      // most recent linked location, falling back to shootLocation, and
      // answers needs_source_data when neither is set. An argument the model
      // can fill in and nothing can use is a worse answer than no argument.
      inputSchema: z.object({
        confirmedRiskProfile: z.enum(["standard", "elevated"]).optional(),
      }),
      execute: async (input) =>
        gatedProposal({
          toolName: "resolve_emergency_hospital",
          actionClass: "sensitive_internal",
          summary: "Look up the nearest emergency hospital for this project's location.",
          proposedPayload: input,
          reasoning: {
            risk: "low",
            whyNow: "A call sheet needs a nearest-hospital line before the shoot.",
            rollbackHint: "The lookup only reads. Nothing is written until you save it.",
          },
        }),
    }),

    sync_project_intelligence: tool({
      description: "Run and persist the deterministic project command audit.",
      inputSchema: z.object({}),
      execute: async () => runProjectCommandAudit({ projectId: ctx.projectId, generatedBy: "assistant", persist: true }),
    }),

    send_email: tool({
      description: "Propose an external project email. Requires producer approval before sending.",
      inputSchema: z.object({ to: z.array(z.string().email()).min(1), subject: z.string(), body: z.string() }),
      execute: async (input) =>
        gatedProposal({
          toolName: "send_email",
          actionClass: "external_send",
          summary: `Email "${input.subject}" to ${input.to.join(", ")}.`,
          proposedPayload: input,
          reasoning: {
            risk: "high",
            rollbackHint: "None. A sent email cannot be recalled.",
          },
        }),
    }),

    list_internal_routes: tool({
      description: "List available internal API routes and methods.",
      inputSchema: z.object({ prefix: z.string().optional() }),
      execute: async ({ prefix }) => findRoutes(prefix).slice(0, 250),
    }),

    call_internal_api: tool({
      description: "Propose an internal API call. Writes and sensitive calls require producer approval.",
      inputSchema: z.object({ path: z.string().startsWith("/api/"), method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]), body: z.unknown().optional() }),
      // A GET used to return `requiresApproval: false` and then do nothing at
      // all, so the read never happened either. The executor is the only thing
      // that can make this call, because it runs under the producer's own
      // session cookie, which a tool does not have. Everything proposes.
      execute: async (input) =>
        gatedProposal({
          toolName: "call_internal_api",
          actionClass: classifyRoute(input.path, input.method),
          summary: `${input.method} ${input.path}`,
          proposedPayload: input,
          reasoning: {
            risk: input.method === "GET" ? "low" : "high",
            ...(input.method === "GET"
              ? { rollbackHint: "None needed. A GET reads and changes nothing." }
              : {}),
          },
        }),
    }),

    // This tool answers "what gear does this workspace own", i.e. the
    // workspace's own gear list (lib/admin-inventory-scope.ts). There is no
    // public rentals site; `active` is returned instead of filtered on so
    // the model can say an item is retired rather than pretend it does not
    // exist.
    inventory_lookup: tool({
      description: "Search the workspace's owned gear list. `active: false` means the item is retired, not that it is unusable.",
      inputSchema: z.object({ query: z.string().optional(), category: z.string().optional(), limit: z.number().int().max(100).optional() }),
      execute: async ({ query, category, limit = 30 }) =>
        prisma.gearItem.findMany({
          where: { ...buildAdminInventoryWhere({ search: query, categoryName: category }), id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
          orderBy: [{ name: "asc" }],
          take: limit,
          select: { id: true, name: true, sku: true, category: true, active: true, quantity: true, dailyRateCents: true, replacementValueCents: true },
        }),
    }),
  };
}

/**
 * Every tool the assistant actually has, derived from the builder.
 *
 * This used to be a hand-written array whose only consumer was a test
 * asserting the array contained certain names. A list checked against itself
 * proves nothing: the nine knowledge tools above were in it, were "built", and
 * every one of them returned an empty context. Deriving the list from the
 * builder at least makes the names true; the tests next to it are what check
 * the tools do something.
 *
 * The context passed here is never used for anything but reading the keys back.
 */
export function projectAssistantToolNames(): string[] {
  return Object.keys(
    buildProjectAssistantTools({ projectId: "", tenantId: "" }),
  ).sort();
}
