import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { runProjectCommandAudit } from "@/lib/production-intelligence/run-project-command-audit";
import { resolveEmergencyHospitalForProject } from "@/lib/production-intelligence/emergency-facilities";
import { logCopilotActivity } from "@/lib/production-intelligence/copilot-audit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const sourceRecordSchema = z.object({
  type: z.string().min(1),
  id: z.string().optional(),
  label: z.string().min(1),
  href: z.string().optional(),
});

const commandActionSchema = z.object({
  operation: z.enum([
    "create_task",
    "draft_email",
    "generate_document",
    "assign_owner",
    "assign_crew",
    "assign_producer",
    "assign_reviewer",
    "mark_resolved",
    "dismiss_with_reason",
    "update_draft",
    "resolve_hospital_from_location",
    "sync_intelligence",
    "generate_discrepancy_report",
  ]),
  actionId: z.string().min(1).optional(),
  title: z.string().min(1).max(300).optional(),
  reason: z.string().max(5000).optional(),
  priority: z.enum(["critical", "high", "medium", "low"]).optional(),
  sourceRecord: sourceRecordSchema.optional(),
  sourceRecords: z.array(sourceRecordSchema).max(20).optional(),
  draftType: z.string().max(100).optional(),
  draftId: z.string().min(1).optional(),
  draftSubject: z.string().max(300).optional(),
  draftBody: z.string().max(20000).optional(),
  ownerLabel: z.string().max(160).optional(),
  ownerId: z.string().max(160).optional(),
  ownerType: z.enum(["admin_user", "contact", "crew_member", "freeform"]).optional(),
  riskProfile: z.enum(["standard", "elevated"]).optional(),
  resolutionNote: z.string().max(2000).optional(),
  dismissalReason: z.string().max(2000).optional(),
});

type CommandActionInput = z.infer<typeof commandActionSchema>;
type AuthenticatedUser = Exclude<Awaited<ReturnType<typeof requireAdminUser>>, NextResponse>;

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

function findingKeyFromActionId(actionId?: string): string | undefined {
  return actionId?.replace(/^action_/, "");
}

function normalizeTitle(body: CommandActionInput) {
  return body.title?.trim() || "Project command action";
}

function normalizeReason(body: CommandActionInput) {
  return body.reason?.trim() || "Prepared from Command.";
}

function sourceRecordsFromBody(body: CommandActionInput) {
  const records = body.sourceRecords ?? (body.sourceRecord ? [body.sourceRecord] : []);
  return records.filter((record) => record.type && record.label);
}

function isProtectedSource(body: CommandActionInput) {
  const haystack = [
    body.title,
    body.reason,
    body.sourceRecord?.type,
    body.sourceRecord?.label,
    ...(body.sourceRecords ?? []).flatMap((record) => [record.type, record.label]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return /\b(safety|legal|insurance|coi|permit|pyro|firearm|fire marshal|minor|release)\b/.test(haystack);
}

function buildDraftSubject(projectName: string, body: CommandActionInput) {
  if (body.draftSubject?.trim()) return body.draftSubject.trim();
  const title = normalizeTitle(body).replace(/^(Resolve|Decide:|Draft|Generate|Build)\s+/i, "");
  if (body.operation === "draft_email") return `Action required: ${title}`;
  if (body.operation === "generate_discrepancy_report") return `${projectName} - Budget discrepancy report`;
  if (body.operation === "generate_document") return `${projectName} - ${title}`;
  return `${projectName} - ${title}`;
}

function buildDraftBody(projectName: string, body: CommandActionInput) {
  if (body.draftBody?.trim()) return body.draftBody.trim();

  const sourceRecords = sourceRecordsFromBody(body);
  const sourceLines = sourceRecords.length
    ? sourceRecords.map((record) => `- ${record.label}${record.href ? ` (${record.href})` : ""}`).join("\n")
    : "- No source record linked.";

  return [
    `Project: ${projectName}`,
    "Draft status: Staged for human review. Nothing has been sent externally.",
    "",
    `Guidance item: ${normalizeTitle(body)}`,
    `Reason: ${normalizeReason(body)}`,
    "",
    "Source evidence:",
    sourceLines,
    "",
    "Producer review notes:",
    "- Confirm owner, recipient, and source record before sending or exporting.",
    "- Do not mark safety, legal, insurance, permit, or budget items resolved from this draft.",
  ].join("\n");
}

async function ensureTaskBoard(projectId: string, tenantId: string) {
  return prisma.taskBoard.upsert({
    where: { projectId },
    update: {},
    create: { tenantId, projectId },
  });
}

async function findOwnerReference(label?: string | null) {
  const query = label?.trim();
  if (!query) return null;
  const queryLower = query.toLowerCase();

  const [memberships, contact, crewMember] = await Promise.all([
    prisma.membership.findMany({
      select: { clerkUserId: true, email: true },
    }),
    prisma.contact.findFirst({
      where: {
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { email: { contains: query, mode: "insensitive" } },
          { company: { contains: query, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, email: true, company: true },
    }),
    prisma.crewMember.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { role: { contains: query, mode: "insensitive" } },
          { email: { contains: query, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, email: true, role: true },
    }),
  ]);
  const memberIds = memberships.map((membership) => membership.clerkUserId);
  const authUsers = memberIds.length
    ? await prisma.authUser.findMany({
        where: { id: { in: memberIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const adminUser = authUsers.find((user) =>
    [user.name, user.email].some((value) => value?.toLowerCase().includes(queryLower)),
  );

  if (adminUser) {
    const membership = memberships.find((item) => item.clerkUserId === adminUser.id);
    return {
      type: "admin_user" as const,
      id: adminUser.id,
      label: adminUser.name ?? membership?.email ?? adminUser.email,
      detail: adminUser.email,
    };
  }
  if (contact) {
    return {
      type: "contact" as const,
      id: contact.id,
      label: contact.name,
      detail: contact.email ?? contact.company,
    };
  }
  if (crewMember) {
    return {
      type: "crew_member" as const,
      id: crewMember.id,
      label: crewMember.name,
      detail: crewMember.role ?? crewMember.email,
    };
  }
  return {
    type: "freeform" as const,
    id: null,
    label: query,
    detail: null,
  };
}

async function updatePersistedFindingStatus(
  projectId: string,
  findingKey: string | undefined,
  status: "resolved" | "dismissed",
) {
  if (!findingKey) return;

  await Promise.all([
    prisma.projectBlocker.updateMany({
      where: { projectId, findingKey, status: "open" },
      data: { status },
    }),
    prisma.projectRisk.updateMany({
      where: { projectId, findingKey, status: "open" },
      data: { status },
    }),
    prisma.projectAccuracyIssue.updateMany({
      where: { projectId, findingKey, status: "open" },
      data: { status },
    }),
    prisma.projectDecision.updateMany({
      where: { projectId, findingKey, status: "open" },
      data: { status: status === "dismissed" ? "deferred" : "approved" },
    }),
  ]);
}

function taskResolutionNote(
  existingNotes: string | null | undefined,
  body: CommandActionInput,
  user: AuthenticatedUser,
) {
  const lines = [
    existingNotes?.trim(),
    [
      `Resolved from project admin by ${user.name || user.email} on ${new Date().toISOString()}.`,
      `Resolution: ${body.resolutionNote?.trim()}`,
      body.ownerLabel?.trim() ? `Owner confirmed: ${body.ownerLabel.trim()}` : null,
    ].filter(Boolean).join("\n"),
  ].filter(Boolean);

  return lines.join("\n\n");
}

async function resolveSourceTask(
  projectId: string,
  body: CommandActionInput,
  user: AuthenticatedUser,
) {
  if (body.sourceRecord?.type !== "task") return null;
  if (!body.sourceRecord.id) {
    return NextResponse.json({ error: "Source task id is required" }, { status: 400 });
  }

  const existingTask = await prisma.task.findFirst({
    where: { id: body.sourceRecord.id },
    include: { board: { select: { projectId: true } } },
  });

  if (!existingTask || existingTask.board.projectId !== projectId) {
    return NextResponse.json({ error: "Source task not found" }, { status: 404 });
  }

  const data: Prisma.TaskUpdateInput = {
    status: "Done",
    notes: taskResolutionNote(existingTask.notes, body, user),
  };

  if (existingTask.status !== "Done") {
    const maxPosition = await prisma.task.aggregate({
      where: { boardId: existingTask.boardId, status: "Done" },
      _max: { position: true },
    });
    data.position = (maxPosition._max.position ?? -1) + 1;
  }

  const task = await prisma.task.update({
    where: { id: existingTask.id },
    data,
    select: { id: true, title: true, status: true },
  });

  return { task };
}

async function POSTInner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const { id: projectId } = await params;

  let body: CommandActionInput;
  try {
    body = commandActionSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json(
      { error: "Invalid command action request", details: String(error) },
      { status: 400 },
    );
  }

  try {
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, tenantId: true, name: true },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (body.operation === "sync_intelligence") {
      const audit = await runProjectCommandAudit({
        projectId,
        generatedBy: "assistant",
      });

      return NextResponse.json({
        ok: true,
        status: "completed",
        audit,
        generatedAt: audit.generatedAt,
      });
    }

    if (body.operation === "resolve_hospital_from_location") {
      const result = await resolveEmergencyHospitalForProject({
        projectId,
        userRequest: body.reason ?? body.title ?? "Set emergency hospital",
        confirmedRiskProfile: body.riskProfile,
        tool: "command-actions.resolve_hospital_from_location",
      });

      if (result.status === "needs_confirmation") {
        await logCopilotActivity({
          projectId,
          userRequest: body.reason ?? body.title,
          action: "resolve_emergency_hospital",
          tool: "command-actions.resolve_hospital_from_location",
          authorityLevel: "L4",
          status: "needs_confirmation",
          confirmationRequired: true,
          reason: result.reason,
        }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));
        return NextResponse.json(result, { status: 409 });
      }
      if (result.status === "needs_source_data" || result.status === "failed") {
        return NextResponse.json(
          { ...result, error: result.reason },
          { status: result.status === "failed" ? 500 : 409 },
        );
      }

      return NextResponse.json({ ok: true, ...result });
    }

    if (
      body.operation === "create_task" ||
      body.operation === "assign_owner" ||
      body.operation === "assign_producer" ||
      body.operation === "assign_reviewer"
    ) {
      const board = await ensureTaskBoard(projectId, project.tenantId);
      const status = "To Do";
      const maxPosition = await prisma.task.aggregate({
        where: { boardId: board.id, status },
        _max: { position: true },
      });
      const ownerReference = await findOwnerReference(body.ownerLabel);

      const ownerLine = body.operation !== "create_task" && body.ownerLabel?.trim()
        ? `\nOwner requested: ${body.ownerLabel.trim()}`
        : "";
      const ownerReferenceLine = ownerReference
        ? `\nOwner reference: ${ownerReference.type}:${ownerReference.id ?? ownerReference.label}${ownerReference.detail ? ` (${ownerReference.detail})` : ""}`
        : "";
      const sourceLine = body.sourceRecord?.href
        ? `\nSource: ${body.sourceRecord.label} (${body.sourceRecord.href})`
        : body.sourceRecord
          ? `\nSource: ${body.sourceRecord.label}`
          : "";

      const task = await prisma.task.create({
        data: {
          tenantId: project.tenantId,
          boardId: board.id,
          title: body.operation !== "create_task"
            ? `${body.operation === "assign_producer" ? "Assign producer" : body.operation === "assign_reviewer" ? "Assign reviewer" : "Assign owner"}: ${normalizeTitle(body)}`
            : normalizeTitle(body),
          description: `${normalizeReason(body)}${ownerLine}${ownerReferenceLine}${sourceLine}`.trim(),
          status,
          position: (maxPosition._max.position ?? -1) + 1,
          priority: body.priority ?? "medium",
          category: "Project Command",
          notes: `Created from Command action ${body.actionId ?? "unknown"}.`,
          isCritical: body.priority === "critical",
          assigneeId: ownerReference?.type === "admin_user" ? ownerReference.id : undefined,
        },
      });

      await logActivity({
        type: "created",
        projectId,
        description: body.operation === "assign_owner"
          ? `Assigned command action owner${body.ownerLabel ? ` to ${body.ownerLabel}` : ""}: ${normalizeTitle(body)}`
          : `Created command task: ${normalizeTitle(body)}`,
        metadata: jsonValue({
          action: "project_command_action",
          operation: body.operation,
          commandActionId: body.actionId,
          taskId: task.id,
          ownerLabel: body.ownerLabel,
          ownerReference,
          sourceRecord: body.sourceRecord,
        }),
      });

      await logCopilotActivity({
        projectId,
        userRequest: body.reason ?? body.title,
        action: body.operation,
        tool: "command-actions",
        authorityLevel: "L3",
        status: "completed",
        fieldsChanged: [
          {
            field: body.operation === "create_task" ? "task" : "task.ownerReference",
            oldValue: null,
            newValue: body.operation === "create_task" ? task.id : ownerReference,
          },
        ],
        confirmationRequired: false,
        reason: normalizeReason(body),
      }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));

      return NextResponse.json({ ok: true, task, ownerReference }, { status: 201 });
    }

    if (body.operation === "assign_crew") {
      if (!body.ownerLabel?.trim()) {
        return NextResponse.json({ error: "Crew name is required" }, { status: 400 });
      }
      const ownerReference = await findOwnerReference(body.ownerLabel);
      const crew = await prisma.projectCrew.create({
        data: {
          tenantId: project.tenantId,
          projectId,
          crewMemberId: ownerReference?.type === "crew_member" ? ownerReference.id : null,
          name: ownerReference?.label ?? body.ownerLabel.trim(),
          role: normalizeTitle(body).replace(/^Assign crew:\s*/i, ""),
          bookingStatus: "suggested",
          notes: `Suggested by Project Intelligence Copilot from ${body.actionId ?? "manual action"}. ${normalizeReason(body)}`,
        },
      });

      await logCopilotActivity({
        projectId,
        userRequest: body.reason ?? body.title,
        action: "assign_crew",
        tool: "command-actions",
        authorityLevel: "L3",
        status: "completed",
        fieldsChanged: [{ field: "projectCrew", oldValue: null, newValue: crew }],
        confirmationRequired: false,
        reason: normalizeReason(body),
      }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));

      return NextResponse.json({ ok: true, crew, ownerReference }, { status: 201 });
    }

    if (
      body.operation === "draft_email" ||
      body.operation === "generate_document" ||
      body.operation === "generate_discrepancy_report"
    ) {
      const draft = await prisma.projectAutomationDraft.create({
        data: {
          tenantId: project.tenantId,
          projectId,
          findingKey: body.actionId ?? `manual_${Date.now()}`,
          generatedBy: "user",
          status: "draft",
          title: normalizeTitle(body),
          draftType: body.draftType ?? (body.operation === "draft_email" ? "client_status_update" : body.operation === "generate_discrepancy_report" ? "budget_discrepancy_report" : "call_sheet_readiness_checklist"),
          reason: normalizeReason(body),
          authorityLevel: body.operation === "generate_discrepancy_report" ? 2 : 3,
          sourceRecords: jsonValue(sourceRecordsFromBody(body)),
          draftSubject: buildDraftSubject(project.name, body),
          draftBody: buildDraftBody(project.name, body),
        },
      });

      await logActivity({
        type: "created",
        projectId,
        description: `Staged command draft: ${draft.title}`,
        metadata: jsonValue({
          action: "project_command_action",
          operation: body.operation,
          commandActionId: body.actionId,
          automationDraftId: draft.id,
          draftType: draft.draftType,
          sourceRecords: sourceRecordsFromBody(body),
        }),
      });

      await logCopilotActivity({
        projectId,
        userRequest: body.reason ?? body.title,
        action: body.operation,
        tool: "command-actions",
        authorityLevel: "L2",
        status: "staged_for_review",
        fieldsChanged: [{ field: "projectAutomationDraft", oldValue: null, newValue: draft.id }],
        confirmationRequired: false,
        reason: normalizeReason(body),
      }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));

      return NextResponse.json({ ok: true, draft }, { status: 201 });
    }

    if (body.operation === "update_draft") {
      if (!body.draftId) {
        return NextResponse.json({ error: "Draft id is required" }, { status: 400 });
      }
      if (!body.draftSubject?.trim() || !body.draftBody?.trim()) {
        return NextResponse.json({ error: "Draft subject and body are required" }, { status: 400 });
      }

      const existingDraft = await prisma.projectAutomationDraft.findFirst({
        where: { id: body.draftId, projectId },
        select: { id: true },
      });

      if (!existingDraft) {
        return NextResponse.json({ error: "Draft not found" }, { status: 404 });
      }

      const draft = await prisma.projectAutomationDraft.update({
        where: { id: existingDraft.id },
        data: {
          draftSubject: body.draftSubject.trim(),
          draftBody: body.draftBody.trim(),
          status: "draft",
        },
      });

      await logActivity({
        type: "updated",
        projectId,
        description: `Updated command draft: ${draft.title}`,
        metadata: jsonValue({
          action: "project_command_action",
          operation: body.operation,
          automationDraftId: draft.id,
        }),
      });

      return NextResponse.json({ ok: true, draft });
    }

    if (body.operation === "dismiss_with_reason") {
      if (!body.dismissalReason?.trim()) {
        return NextResponse.json({ error: "Dismissal reason is required" }, { status: 400 });
      }

      await updatePersistedFindingStatus(projectId, findingKeyFromActionId(body.actionId), "dismissed");
      await logActivity({
        type: "updated",
        projectId,
        description: `Dismissed Command item: ${normalizeTitle(body)}`,
        metadata: jsonValue({
          action: "project_command_action",
          operation: body.operation,
          commandActionId: body.actionId,
          reason: body.dismissalReason.trim(),
          sourceRecord: body.sourceRecord,
        }),
      });

      await logCopilotActivity({
        projectId,
        userRequest: body.reason ?? body.title,
        action: "dismiss_with_reason",
        tool: "command-actions",
        authorityLevel: "L3",
        status: "completed",
        fieldsChanged: [{ field: "finding.status", oldValue: "open", newValue: "dismissed" }],
        confirmationRequired: true,
        reason: body.dismissalReason.trim(),
      }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));

      return NextResponse.json({ ok: true, status: "dismissed" });
    }

    if (body.operation === "mark_resolved") {
      if (!body.resolutionNote?.trim()) {
        return NextResponse.json({ error: "Resolution note is required" }, { status: 400 });
      }
      if (isProtectedSource(body) && body.sourceRecord?.type !== "task") {
        return NextResponse.json(
          {
            error: "Safety, legal, insurance, permit, release, and similar high-consequence items should be handled from their source record.",
          },
          { status: 409 },
        );
      }

      const sourceResolution = await resolveSourceTask(projectId, body, user);
      if (sourceResolution instanceof NextResponse) return sourceResolution;

      await updatePersistedFindingStatus(projectId, findingKeyFromActionId(body.actionId), "resolved");
      await logActivity({
        type: "updated",
        projectId,
        description: `Resolved Command item: ${normalizeTitle(body)}`,
        metadata: jsonValue({
          action: "project_command_action",
          operation: body.operation,
          commandActionId: body.actionId,
          reason: body.resolutionNote.trim(),
          ownerLabel: body.ownerLabel?.trim() || undefined,
          sourceRecord: body.sourceRecord,
          sourceTaskId: sourceResolution?.task.id,
        }),
      });

      await logCopilotActivity({
        projectId,
        userRequest: body.reason ?? body.title,
        action: "mark_resolved",
        tool: "command-actions",
        authorityLevel: "L3",
        status: "completed",
        fieldsChanged: [{ field: "finding.status", oldValue: "open", newValue: "resolved" }],
        confirmationRequired: false,
        reason: body.resolutionNote.trim(),
      }).catch((e) => logError({ route: "command-actions.logCopilotActivity" }, e));

      return NextResponse.json({ ok: true, status: "resolved", source: sourceResolution });
    }

    return NextResponse.json({ error: "Unsupported command action" }, { status: 400 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/command-actions", projectId }, error);
    return NextResponse.json({ error: "Failed to complete command action" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
