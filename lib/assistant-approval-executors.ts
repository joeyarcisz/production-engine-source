import {
  Prisma,
  ProjectPhase,
  ProjectStatus,
  type TenantConfig,
} from "@prisma/client";
import { z } from "zod";
import { classifyRoute } from "@/lib/api-route-catalog";
import { logActivity } from "@/lib/activity";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { logError } from "@/lib/logger";
import { findNearestHospital } from "@/lib/places/hospital-lookup";
import { prisma } from "@/lib/prisma";
import { emitProjectUpdated } from "@/lib/api-v1/webhook-payloads";
import { isEmailAccepted, sendEmail } from "@/lib/resend-client";

export const GATED_TOOL_NAMES = [
  "update_project_fields",
  "resolve_emergency_hospital",
  "send_email",
  "remove_crew_member",
  "remove_equipment",
  "call_internal_api",
] as const;

export type GatedToolName = (typeof GATED_TOOL_NAMES)[number];

export function isGatedToolName(value: string): value is GatedToolName {
  return (GATED_TOOL_NAMES as readonly string[]).includes(value);
}

interface ApprovalExecutorContext {
  projectId: string;
  baseUrl: string;
  cookieHeader?: string;
}

const updateProjectSchema = z.object({
  updates: z.record(z.string(), z.unknown()),
});

const removeRowSchema = z.object({ id: z.string().min(1) });

const sendEmailSchema = z.object({
  to: z.array(z.string().email()).min(1).max(10),
  subject: z.string().min(1),
  body: z.string().min(1),
});

const callInternalApiSchema = z.object({
  path: z.string().regex(/^\/api(?:\/|$)/),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  body: z.unknown().optional(),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
});

const resolveHospitalSchema = z.object({
  confirmedRiskProfile: z.enum(["standard", "elevated"]).optional(),
});

const projectPhaseValues = new Set<string>(Object.values(ProjectPhase));
const projectStatusValues = new Set<string>(Object.values(ProjectStatus));

function asNullableString(value: unknown) {
  if (value === null) return null;
  return typeof value === "string" ? value.trim() || null : undefined;
}

function asNullableDate(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function centsFromDollars(value: unknown) {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value * 100)
    : undefined;
}

function projectUpdateData(
  updates: Record<string, unknown>,
): Prisma.ProjectUncheckedUpdateInput {
  const data: Prisma.ProjectUncheckedUpdateInput = {};
  const stringFields = [
    "agency",
    "clientName",
    "description",
    "deliverableNotes",
    "director",
    "notes",
    "poNumber",
    "producer",
    "projectType",
    "shootLocation",
  ] as const;

  for (const field of stringFields) {
    if (!(field in updates)) continue;
    const value = asNullableString(updates[field]);
    if (value !== undefined) data[field] = value;
  }

  if ("title" in updates) {
    const name = asNullableString(updates.title);
    if (name) data.name = name;
  }
  if ("name" in updates) {
    const name = asNullableString(updates.name);
    if (name) data.name = name;
  }
  if ("contactId" in updates) {
    const contactId = asNullableString(updates.contactId);
    if (contactId !== undefined) data.contactId = contactId;
  }
  if ("startDate" in updates) {
    const startDate = asNullableDate(updates.startDate);
    if (startDate !== undefined) data.startDate = startDate;
  }
  if ("endDate" in updates) {
    const endDate = asNullableDate(updates.endDate);
    if (endDate !== undefined) data.endDate = endDate;
  }
  if ("budgetLow" in updates) {
    const budgetLowCents = centsFromDollars(updates.budgetLow);
    if (budgetLowCents !== undefined) data.budgetLowCents = budgetLowCents;
  }
  if ("budgetHigh" in updates) {
    const budgetHighCents = centsFromDollars(updates.budgetHigh);
    if (budgetHighCents !== undefined) data.budgetHighCents = budgetHighCents;
  }
  if (typeof updates.phase === "string" && projectPhaseValues.has(updates.phase)) {
    data.phase = updates.phase as ProjectPhase;
  }
  if (
    typeof updates.status === "string" &&
    projectStatusValues.has(updates.status)
  ) {
    data.status = updates.status as ProjectStatus;
  }
  return data;
}

function locationAddress(location: {
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}) {
  return [location.address, location.city, location.state, location.zip]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(", ");
}

function mailFrom(config: Pick<TenantConfig, "resendSenderEmail"> | null) {
  return config?.resendSenderEmail?.trim() || process.env.PE_MAIL_FROM?.trim();
}

export function buildAssistantApprovalExecutors({
  projectId,
  baseUrl,
  cookieHeader,
}: ApprovalExecutorContext) {
  async function updateProjectFields(payload: unknown) {
    const { updates } = updateProjectSchema.parse(payload);
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) return { error: "Project not found" as const };

    const data = projectUpdateData(updates);
    const changed = Object.keys(data);
    if (changed.length === 0) {
      return { error: "No updatable fields provided" as const };
    }
    // project_updated is queued in the same transaction as the change.
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.project.update({
        where: { id: project.id },
        data,
        select: {
          id: true,
          name: true,
          status: true,
          phase: true,
          updatedAt: true,
        },
      });
      await emitProjectUpdated(tx, project.id);
      return row;
    });
    await logActivity({
      type: "updated",
      description: `Assistant updated ${changed.join(", ")}`,
      projectId,
      metadata: {
        action: "assistant_chat_field_update",
        fields: changed,
      },
    });
    return { ok: true as const, applied: changed, project: updated };
  }

  async function removeCrewMember(payload: unknown) {
    const { id } = removeRowSchema.parse(payload);
    const row = await prisma.projectCrew.findFirst({
      where: { id, projectId },
      select: { id: true, name: true, crewMemberId: true },
    });
    if (!row) return { error: "Crew member not found" as const };
    await prisma.projectCrew.delete({ where: { id: row.id } });
    if (row.crewMemberId) await syncCrewPaySupersession(projectId, row.crewMemberId);
    await logActivity({
      type: "updated",
      description: `Assistant removed crew member: ${row.name}`,
      projectId,
      metadata: {
        action: "assistant_chat_remove_crew_member",
        removedId: row.id,
      },
    });
    return { ok: true as const, removedId: row.id };
  }

  async function removeEquipment(payload: unknown) {
    const { id } = removeRowSchema.parse(payload);
    const row = await prisma.projectEquipment.findFirst({
      where: { id, projectId },
      select: { id: true, name: true },
    });
    if (!row) return { error: "Equipment not found" as const };
    await prisma.projectEquipment.delete({ where: { id: row.id } });
    await logActivity({
      type: "updated",
      description: `Assistant removed equipment: ${row.name}`,
      projectId,
      metadata: {
        action: "assistant_chat_remove_equipment",
        removedId: row.id,
      },
    });
    return { ok: true as const, removedId: row.id };
  }

  async function sendApprovedEmail(payload: unknown) {
    const input = sendEmailSchema.parse(payload);
    if (!process.env.RESEND_API_KEY) {
      return { error: "Email delivery is not configured" as const };
    }
    const config = await prisma.tenantConfig.findFirst({
      select: {
        resendSenderEmail: true,
        replyToEmail: true,
        bccEmail: true,
      },
    });
    const from = mailFrom(config);
    if (!from) return { error: "Sender email is not configured" as const };

    const results = await Promise.all(
      input.to.map(async (email) => {
        const result = await sendEmail(
          {
            from,
            to: email,
            subject: input.subject,
            text: input.body,
            replyTo: config?.replyToEmail ?? undefined,
            bcc: config?.bccEmail ?? undefined,
          },
          { route: "assistant-chat:send_email" },
        );
        return isEmailAccepted(result)
          ? { ok: true as const, email, id: result.id }
          : {
              ok: false as const,
              email,
              error: result.error ?? "Email provider did not accept the message",
            };
      }),
    );
    const sent = results.filter((result) => result.ok).length;
    if (sent > 0) {
      await logActivity({
        type: "email_sent",
        description: `Assistant sent: ${input.subject} (${sent}/${input.to.length})`,
        projectId,
        metadata: {
          action: "assistant_chat_email",
          subject: input.subject,
          to: input.to,
          sent,
          failed: input.to.length - sent,
        },
      });
    }
    return {
      ok: sent === input.to.length,
      sent,
      failed: input.to.length - sent,
      results,
    };
  }

  async function resolveEmergencyHospital(payload: unknown) {
    const input = resolveHospitalSchema.parse(payload);
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        shootLocation: true,
        safetyPlan: { select: { id: true } },
        projectLocations: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          include: { location: true },
        },
      },
    });
    if (!project) return { error: "Project not found" as const };

    const linkedLocation = project.projectLocations[0]?.location;
    const address = linkedLocation
      ? locationAddress(linkedLocation)
      : project.shootLocation?.trim() || "";
    if (!address) {
      return {
        status: "needs_source_data" as const,
        reason: "Set a project location before resolving an emergency hospital.",
        nextAction: "set_location" as const,
      };
    }
    const result = await findNearestHospital(address);
    if (!result.ok) {
      return {
        status: "needs_source_data" as const,
        reason: result.reason,
        message: result.message,
        nextAction: "choose_hospital_manually" as const,
      };
    }

    const data = {
      hospitalName: result.hospital.name,
      hospitalAddress: result.hospital.address,
      hospitalPhone: result.hospital.phone,
      hospitalDistance: result.hospital.distance,
    };
    const safetyPlan = project.safetyPlan
      ? await prisma.safetyPlan.update({
          where: { id: project.safetyPlan.id },
          data,
        })
      : await prisma.safetyPlan.create({
          data: { tenantId: project.tenantId, projectId, ...data },
        });
    await logActivity({
      type: "updated",
      description: `Assistant resolved emergency hospital: ${result.hospital.name}`,
      projectId,
      metadata: {
        action: "assistant_chat_resolve_emergency_hospital",
        riskProfile: input.confirmedRiskProfile ?? null,
        safetyPlanId: safetyPlan.id,
      },
    });
    return {
      status: "completed" as const,
      safetyPlanId: safetyPlan.id,
      hospital: result.hospital,
      riskProfile: input.confirmedRiskProfile ?? "standard",
      source: "google_places",
      caveat: "Verify routing and current facility details before distribution.",
    };
  }

  async function callInternalApi(payload: unknown) {
    const input = callInternalApiSchema.parse(payload);
    if (classifyRoute(input.path, input.method) === "forbidden_money_movement") {
      return {
        ok: false as const,
        status: "failed" as const,
        error: "Money movement is not allowed through the project assistant.",
      };
    }

    const origin = new URL(baseUrl).origin;
    const url = new URL(input.path, origin);
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) {
      return {
        ok: false as const,
        status: "failed" as const,
        error: "Internal API path is invalid.",
      };
    }
    for (const [key, value] of Object.entries(input.query ?? {})) {
      url.searchParams.set(key, String(value));
    }

    const response = await fetch(url, {
      method: input.method,
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      ...(input.body !== undefined && input.method !== "GET"
        ? { body: JSON.stringify(input.body) }
        : {}),
    });
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Preserve non-JSON route responses as text.
    }
    if (!response.ok) {
      const error =
        body && typeof body === "object" && "error" in body
          ? String((body as { error?: unknown }).error)
          : `HTTP ${response.status}`;
      return {
        ok: false as const,
        status: "failed" as const,
        httpStatus: response.status,
        error,
        body,
      };
    }
    if (input.method === "DELETE") {
      await logActivity({
        type: "updated",
        description: `Assistant DELETE ${input.path} returned ${response.status}`,
        projectId,
        metadata: {
          action: "assistant_chat_call_internal_api",
          method: input.method,
          path: input.path,
          status: response.status,
        },
      });
    }
    return {
      ok: true as const,
      status: "completed" as const,
      httpStatus: response.status,
      body,
    };
  }

  const executors: Record<GatedToolName, (payload: unknown) => Promise<unknown>> = {
    update_project_fields: updateProjectFields,
    resolve_emergency_hospital: resolveEmergencyHospital,
    send_email: sendApprovedEmail,
    remove_crew_member: removeCrewMember,
    remove_equipment: removeEquipment,
    call_internal_api: callInternalApi,
  };
  return executors;
}

export async function executeApprovedAssistantAction(
  context: ApprovalExecutorContext,
  toolName: GatedToolName,
  payload: unknown,
) {
  try {
    return await buildAssistantApprovalExecutors(context)[toolName](payload);
  } catch (error) {
    logError(
      { route: "assistant-chat:approved-action", toolName, projectId: context.projectId },
      error,
    );
    throw error;
  }
}
