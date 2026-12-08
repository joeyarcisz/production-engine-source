import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { PrismaTransactionClient } from "@/lib/sequence-number";

export type ProjectClientScopeResponseAction = "confirm" | "approve" | "revise";
export type NormalizedProjectClientScopeResponseAction = "confirm" | "revise";

export const DEFAULT_SCOPE_CONFIRM_TASK_TITLE = "Confirm client scope response";
export const DEFAULT_SCOPE_REVISION_TASK_TITLE = "Handle client scope revisions";

export class ProjectClientScopeResponseError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ProjectClientScopeResponseError";
    this.status = status;
  }
}

export interface RecordProjectClientScopeResponseInput {
  projectId: string;
  tenantId?: string;
  action: ProjectClientScopeResponseAction;
  message?: string | null;
  source: string;
  sourceLabel?: string;
  sourceUrl?: string | null;
  clientLabel?: string | null;
  scopeLabel?: string;
  confirmationTaskTitle?: string;
  revisionTaskTitle?: string;
}

function normalizeAction(
  action: ProjectClientScopeResponseAction,
): NormalizedProjectClientScopeResponseAction {
  return action === "revise" ? "revise" : "confirm";
}

function compactMessage(message: string) {
  return message.replace(/\s+/g, " ").trim();
}

function quoteExcerpt(message: string) {
  const compact = compactMessage(message);
  return compact.length > 220 ? `${compact.slice(0, 217).trim()}...` : compact;
}

function responseDescription({
  action,
  clientLabel,
  sourceLabel,
  scopeLabel,
  message,
}: {
  action: NormalizedProjectClientScopeResponseAction;
  clientLabel: string;
  sourceLabel?: string;
  scopeLabel: string;
  message: string;
}) {
  const sourcePhrase = sourceLabel ? ` from ${sourceLabel}` : "";
  if (action === "confirm") {
    return `${clientLabel} confirmed ${scopeLabel}${sourcePhrase}.`;
  }

  return `${clientLabel} requested scope revisions${sourcePhrase}: "${quoteExcerpt(message)}"`;
}

function appendSourceToNotes(label: string | undefined, sourceUrl: string | null | undefined) {
  if (sourceUrl) return `${label ?? "source"} (${sourceUrl})`;
  return label ?? "Project Engine";
}

async function createTaskAtEnd(
  tx: Pick<PrismaTransactionClient, "task">,
  {
    boardId,
    status,
    data,
  }: {
    boardId: string;
    status: string;
    data: Omit<Prisma.TaskUncheckedCreateInput, "boardId" | "status" | "position">;
  },
) {
  const maxPosition = await tx.task.aggregate({
    where: { boardId, status },
    _max: { position: true },
  });

  return tx.task.create({
    data: {
      ...data,
      boardId,
      status,
      position: (maxPosition._max.position ?? -1) + 1,
    },
  });
}

export async function recordProjectClientScopeResponse({
  projectId,
  tenantId,
  action,
  message,
  source,
  sourceLabel,
  sourceUrl,
  clientLabel,
  scopeLabel = "scope",
  confirmationTaskTitle = DEFAULT_SCOPE_CONFIRM_TASK_TITLE,
  revisionTaskTitle = DEFAULT_SCOPE_REVISION_TASK_TITLE,
}: RecordProjectClientScopeResponseInput) {
  const normalizedAction = normalizeAction(action);
  const cleanMessage = compactMessage(message ?? "");

  if (normalizedAction === "revise" && !cleanMessage) {
    throw new ProjectClientScopeResponseError("Revision notes are required");
  }

  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findFirst({
      where: {
        id: projectId,
        deletedAt: null,
        ...(tenantId ? { tenantId } : {}),
      },
      select: { id: true, tenantId: true, clientName: true },
    });

    if (!project) return null;

    const now = new Date();
    const actorLabel = clientLabel?.trim() || project.clientName || "Client";
    const sourceForNotes = appendSourceToNotes(sourceLabel, sourceUrl);

    await tx.activity.create({
      data: {
        // Tenant scope cannot infer a transaction create's project owner.
        // The source project is already tenant-filtered above, so carrying its
        // owner here is the required multi-tenant seam.
        tenantId: project.tenantId,
        type: "note",
        description: responseDescription({
          action: normalizedAction,
          clientLabel: actorLabel,
          sourceLabel,
          scopeLabel,
          message: cleanMessage,
        }),
        projectId,
        metadata: {
          source,
          action: normalizedAction,
          rawAction: action,
          message: cleanMessage || null,
          publicScopeUrl: sourceUrl ?? null,
          sourceUrl: sourceUrl ?? null,
          submittedAt: now.toISOString(),
          responderLabel: actorLabel,
        } satisfies Prisma.InputJsonObject,
      },
    });

    await tx.project.update({
      where: { id: projectId },
      data: { updatedAt: now },
    });

    const taskBoard = await tx.taskBoard.upsert({
      where: { projectId },
      // GLM has one board per project. PE retains that shape and attaches the
      // board to the project owner's tenant before the scoped client stamps it.
      create: { tenantId: project.tenantId, projectId },
      update: {},
      select: { id: true },
    });

    const confirmationTask = await tx.task.findFirst({
      where: { boardId: taskBoard.id, title: confirmationTaskTitle },
      select: { id: true },
    });

    const confirmationStatus =
      normalizedAction === "confirm" ? "Done" : "In Progress";
    const confirmationNotes =
      normalizedAction === "confirm"
        ? `Client confirmed scope from ${sourceForNotes} on ${now.toISOString()}.`
        : `Client requested revisions from ${sourceForNotes} on ${now.toISOString()}.`;

    if (confirmationTask) {
      await tx.task.update({
        where: { id: confirmationTask.id },
        data: {
          status: confirmationStatus,
          notes: confirmationNotes,
        },
      });
    } else {
      await createTaskAtEnd(tx, {
        boardId: taskBoard.id,
        status: confirmationStatus,
        data: {
          tenantId: project.tenantId,
          title: confirmationTaskTitle,
          description: "Client scope response recorded for this project.",
          priority: "high",
          category: "scope",
          isCritical: normalizedAction !== "confirm",
          notes: confirmationNotes,
        },
      });
    }

    if (normalizedAction === "revise") {
      const existingRevisionTask = await tx.task.findFirst({
        where: { boardId: taskBoard.id, title: revisionTaskTitle },
        select: { id: true },
      });

      const revisionNotes = `Latest revision request received ${now.toISOString()} from ${sourceForNotes}`;

      if (existingRevisionTask) {
        await tx.task.update({
          where: { id: existingRevisionTask.id },
          data: {
            status: "To Do",
            priority: "high",
            isCritical: true,
            description: cleanMessage,
            notes: revisionNotes,
          },
        });
      } else {
        await createTaskAtEnd(tx, {
          boardId: taskBoard.id,
          status: "To Do",
          data: {
            tenantId: project.tenantId,
            title: revisionTaskTitle,
            description: cleanMessage,
            priority: "high",
            category: "scope",
            isCritical: true,
            notes: revisionNotes,
          },
        });
      }
    }

    return {
      success: true as const,
      projectId,
      action: normalizedAction,
    };
  });
}
