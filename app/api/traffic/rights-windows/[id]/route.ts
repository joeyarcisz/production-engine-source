/**
 * One rights window: read, correct, remove.
 *
 * TWO THINGS THE END DATE CONTROLS. `endsAt` is not just a display field. POST
 * ../route.ts creates three ExpirationEvent rows at 60, 30 and 7 days before
 * it, and those are what warn a producer that an asset is about to be out of
 * licence. Move the end date and leave the events alone and the warnings fire
 * against a date that no longer exists, so the PATCH rebuilds them.
 *
 * It rebuilds only the ones nobody has touched. An event with `firedAt` is
 * history, and an event with `acknowledgedAt` carries a named producer saying
 * they saw the warning and handled it (POST
 * /api/traffic/expiration-events/[id]/acknowledge). Regenerating those would
 * quietly un-acknowledge a handled expiry.
 *
 * THE DELETE REFUSES RATHER THAN CASCADING over the same signatures.
 * ExpirationEvent.rightsWindow is `onDelete: Cascade` and neither table has a
 * `deletedAt`, so deleting a window with an acknowledged alert erases that
 * record with no way back. A window nobody has acknowledged deletes normally.
 * The rule is in lib/traffic-guards.ts.
 *
 * `deliverableId` and `projectId` are not in the PATCH schema, so no
 * client-supplied relation FK reaches the write. Moving a window to a
 * different deliverable would change which asset is licensed, which is a new
 * window, not an edit.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  adminDateInputSchema,
  normalizeAdminDateInputInZone,
} from "@/lib/admin-date-input";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import {
  RIGHTS_LOOKAHEAD_DAYS,
  rightsWindowDeleteBlock,
  rightsWindowLookaheadRebuild,
} from "@/lib/traffic-guards";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  mediaScope: z.string().trim().min(1).optional(),
  territory: z.string().trim().min(1).optional(),
  startsAt: adminDateInputSchema.optional(),
  endsAt: adminDateInputSchema.optional(),
  renewalTerms: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      deliverable: { select: { id: true, title: true } },
      project: { select: { id: true, name: true } },
      expirationEvents: { orderBy: { daysBefore: "desc" } },
    },
  } as const;
}

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const row = await prisma.rightsWindow.findFirst(loadArgs(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/rights-windows/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const existing = await prisma.rightsWindow.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.projectId,
      "update a rights window",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    // A bare YYYY-MM-DD from the detail page's date fields is that day in the
    // workspace's zone, where every rights surface prints it: the start is the
    // day's first instant and the end its last, so a window runs through the
    // day it names. Read as UTC midnight, it printed as the day before.
    const timeZone = await getTenantTimeZone();
    const nextStartsAt =
      body.startsAt !== undefined
        ? normalizeAdminDateInputInZone(body.startsAt, "start", timeZone)
        : existing.startsAt;
    const nextEndsAt =
      body.endsAt !== undefined
        ? normalizeAdminDateInputInZone(body.endsAt, "end", timeZone)
        : existing.endsAt;

    // The create refuses the same shape; an edit that could invert the window
    // would make "days remaining" negative forever.
    if (!nextStartsAt || !nextEndsAt || nextEndsAt <= nextStartsAt) {
      return NextResponse.json(
        { error: "End date must be after start date" },
        { status: 400 },
      );
    }

    const rebuild = rightsWindowLookaheadRebuild({
      currentEndsAt: existing.endsAt,
      nextEndsAt: body.endsAt !== undefined ? nextEndsAt : undefined,
    });

    const row = await prisma.$transaction(async (tx) => {
      if (rebuild) {
        // Fired and acknowledged events are history and stay. Only the
        // untouched lookaheads are re-pointed at the new end date.
        await tx.expirationEvent.deleteMany({
          where: {
            rightsWindowId: id,
            firedAt: null,
            acknowledgedAt: null,
          },
        });
      }

      const updated = await tx.rightsWindow.update({
        where: { id },
        data: {
          ...(body.mediaScope !== undefined
            ? { mediaScope: body.mediaScope }
            : {}),
          ...(body.territory !== undefined ? { territory: body.territory } : {}),
          ...(body.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
          ...(body.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
          ...(body.renewalTerms !== undefined
            ? { renewalTerms: body.renewalTerms }
            : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
        },
      });

      if (rebuild) {
        // Skip a lookahead a surviving fired/acknowledged event already covers,
        // or the window ends up with two rows for the same day.
        const kept = await tx.expirationEvent.findMany({
          where: { rightsWindowId: id },
          select: { daysBefore: true },
        });
        const keptDays = new Set(kept.map((event) => event.daysBefore));
        const toCreate = RIGHTS_LOOKAHEAD_DAYS.filter(
          (daysBefore) => !keptDays.has(daysBefore),
        );
        if (toCreate.length > 0) {
          await tx.expirationEvent.createMany({
            data: toCreate.map((daysBefore) => ({
              tenantId: auth.tenantId,
              rightsWindowId: id,
              daysBefore,
            })),
          });
        }
      }

      return updated;
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated rights window ${row.mediaScope} / ${row.territory} on ${existing.deliverable.title}`,
        projectId: existing.projectId,
        metadata: {
          action: "update_rights_window",
          rightsWindowId: id,
          lookaheadRebuilt: rebuild,
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/traffic/rights-windows/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ...row, lookaheadRebuilt: rebuild });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/traffic/rights-windows/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const existing = await prisma.rightsWindow.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.projectId,
      "delete a rights window",
    );
    if (closedRefusal) return closedRefusal;

    const acknowledgedEventCount = existing.expirationEvents.filter(
      (event) => event.acknowledgedAt !== null,
    ).length;

    const block = rightsWindowDeleteBlock({
      acknowledgedEventCount,
      mediaScope: existing.mediaScope,
      territory: existing.territory,
    });
    if (block.blocked) {
      return NextResponse.json({ error: block.reason }, { status: 409 });
    }

    // The remaining events cascade with the window. They are pure lookahead
    // rows derived from `endsAt` that nobody has acted on, so there is nothing
    // in them to keep.
    const cascadedEvents = existing.expirationEvents.length;
    await prisma.rightsWindow.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted rights window ${existing.mediaScope} / ${existing.territory} from ${existing.deliverable.title}`,
        projectId: existing.projectId,
        metadata: {
          action: "delete_rights_window",
          rightsWindowId: id,
          cascadedExpirationEvents: cascadedEvents,
        },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/rights-windows/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true, cascadedExpirationEvents: cascadedEvents });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/rights-windows/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
