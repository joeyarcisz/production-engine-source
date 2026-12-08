import { withTenantRoute } from "@/lib/route-tenant";
/**
 * RM Phase 1: PersonFollowUp per-row mutations.
 *
 *   PATCH  body actions:
 *     { action: "complete" }          mark completedAt = now. If
 *                                      recurringDays is set, spawn a new
 *                                      row at now + recurringDays.
 *     { action: "snooze", snoozeUntil } push snoozeUntil out to a future date.
 *     { action: "edit", title?, type?, dueAt?, recurringDays? } edit fields in place.
 *   DELETE soft-delete (deletedAt = now).
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logPersonTouch } from "@/lib/people/log-touch";
import { logError } from "@/lib/logger";

interface PatchBody {
  action?: unknown;
  snoozeUntil?: unknown;
  title?: unknown;
  type?: unknown;
  dueAt?: unknown;
  recurringDays?: unknown;
}

function trim(raw: unknown, maxLen = 200): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (v.length === 0) return null;
  return v.slice(0, maxLen);
}

function parseDate(raw: unknown): Date | null {
  if (typeof raw !== "string") return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseRecurring(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return undefined;
  const int = Math.floor(n);
  if (int < 1 || int > 3650) return undefined;
  return int;
}

async function loadOwned(
  personId: string,
  followupId: string,
  tenantId: string,
) {
  const row = await prisma.personFollowUp.findFirst({
    where: { id: followupId },
    select: {
      id: true,
      personId: true,
      tenantId: true,
      title: true,
      type: true,
      dueAt: true,
      completedAt: true,
      recurringDays: true,
      deletedAt: true,
    },
  });
  if (!row) return { error: "Not found" as const, status: 404 };
  if (row.tenantId !== tenantId)
    return { error: "Forbidden" as const, status: 403 };
  if (row.personId !== personId)
    return { error: "Mismatched person" as const, status: 400 };
  if (row.deletedAt)
    return { error: "Deleted" as const, status: 410 };
  return { row };
}

async function PATCH_inner(
  req: Request,
  { params }: { params: Promise<{ id: string; followupId: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id, followupId } = await params;

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const loaded = await loadOwned(id, followupId, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }
  const row = loaded.row;

  try {
    if (body.action === "complete") {
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.personFollowUp.update({
          where: { id: followupId },
          data: { completedAt: now, snoozeUntil: null },
        });
        if (row.recurringDays && !row.completedAt) {
          await tx.personFollowUp.create({
            data: {
              tenantId: row.tenantId,
              personId: row.personId,
              title: row.title,
              type: row.type,
              dueAt: new Date(now.getTime() + row.recurringDays * 86_400_000),
              recurringDays: row.recurringDays,
              createdBy: user.id ?? null,
            },
          });
        }
      });
      await logPersonTouch({
        personId: id,
        tenantId: user.tenantId,
        type: row.type === "call" ? "call" : row.type === "meet" ? "meeting" : "note",
        description: `Follow-up done: ${row.title}`,
        metadata: { followUpId: followupId, recurring: !!row.recurringDays },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "snooze") {
      const until = parseDate(body.snoozeUntil);
      if (!until) {
        return NextResponse.json(
          { ok: false, error: "snoozeUntil must be a valid ISO date." },
          { status: 400 },
        );
      }
      await prisma.personFollowUp.update({
        where: { id: followupId },
        data: { snoozeUntil: until },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "edit") {
      const data: Record<string, string | number | Date | null> = {};
      const title = trim(body.title);
      if (title) data.title = title;
      const type = trim(body.type, 40);
      if (type) data.type = type;
      const dueAt = parseDate(body.dueAt);
      if (dueAt) data.dueAt = dueAt;
      const recurringDays = parseRecurring(body.recurringDays);
      if (recurringDays !== undefined) data.recurringDays = recurringDays;
      if (Object.keys(data).length === 0) {
        return NextResponse.json({ ok: true, unchanged: true });
      }
      await prisma.personFollowUp.update({
        where: { id: followupId },
        data,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { ok: false, error: "action must be 'complete', 'snooze', or 'edit'." },
      { status: 400 },
    );
  } catch (err) {
    logError(
      { route: "PATCH /api/people/[id]/followups/[followupId]" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to update follow-up" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string; followupId: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id, followupId } = await params;

  const loaded = await loadOwned(id, followupId, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }

  try {
    await prisma.personFollowUp.update({
      where: { id: followupId },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "DELETE /api/people/[id]/followups/[followupId]" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to delete follow-up" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
