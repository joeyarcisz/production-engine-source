/**
 * RM Phase 1: centralized "log a touch" helper.
 *
 * Activity rows correlate to a Person via the projection FKs that already
 * exist on Activity (contactId / crewMemberId / castMemberId). There is no
 * direct Activity.personId. This helper resolves the right projection FK
 * for a given Person, then writes the Activity row plus its metadata.
 *
 * Use this from:
 *   1. The manual "Log touch" form on the contact card (see
 *      app/api/people/[id]/touches/route.ts).
 *   2. Any future mutation point that wants to auto-log a touch
 *      (Resend email send, share-callsheet, share-estimate, etc.). The
 *      one-line `await logPersonTouch({ ... })` keeps callers simple.
 */
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import type { Prisma } from "@prisma/client";

type ActivityType = Prisma.ActivityCreateInput["type"];

export interface LogPersonTouchParams {
  personId: string;
  tenantId: string;
  type: ActivityType;
  description: string;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Resolve the projection FK Activity should attach to. Prefers Crew, then
 * Cast, then Contact, matching the convention already in use at
 * app/api/people/[id]/route.ts.
 */
async function resolveProjectionFk(
  personId: string,
): Promise<{ contactId?: string; crewMemberId?: string; castMemberId?: string }> {
  const [crew, cast, contact] = await Promise.all([
    prisma.crewMember.findFirst({
      where: { personId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
    prisma.castMember.findFirst({
      where: { personId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
    prisma.contact.findFirst({
      where: { personId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
  ]);
  if (crew) return { crewMemberId: crew.id };
  if (cast) return { castMemberId: cast.id };
  if (contact) return { contactId: contact.id };
  return {};
}

export async function logPersonTouch(
  params: LogPersonTouchParams,
): Promise<void> {
  const fk = await resolveProjectionFk(params.personId);
  // If a Person has no projection rows, there is no Activity FK to attach.
  // metadata.personId remains the durable identity link, and the person
  // detail loader includes that path alongside the projection FKs.
  await logActivity({
    type: params.type,
    description: params.description,
    metadata: {
      ...((params.metadata ?? {}) as Record<string, unknown>),
      personId: params.personId,
    },
    tenantId: params.tenantId,
    ...fk,
  });
}
