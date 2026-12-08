import { withTenantRoute } from "@/lib/route-tenant";
/**
 * RM Phase 1: PersonFollowUp list + create.
 *
 *   GET  ?showCompleted=1 returns active rows plus the last 30d of
 *        completed rows; default returns only active (not completed,
 *        not soft-deleted).
 *   POST creates a new follow-up. Body: { title, type, dueAt, recurringDays? }
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logPersonTouch } from "@/lib/people/log-touch";
import { logError } from "@/lib/logger";

interface CreateBody {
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

function parseRecurring(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const int = Math.floor(n);
  if (int < 1 || int > 3650) return null;
  return int;
}

async function loadOwnedPerson(personId: string, tenantId: string) {
  const person = await prisma.person.findFirst({
    where: { id: personId },
    select: { id: true, tenantId: true, displayName: true, deletedAt: true },
  });
  if (!person) return { error: "Not found" as const, status: 404 };
  if (person.tenantId !== tenantId)
    return { error: "Forbidden" as const, status: 403 };
  if (person.deletedAt)
    return { error: "Archived" as const, status: 410 };
  return { person };
}

async function GET_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  const loaded = await loadOwnedPerson(id, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }

  const url = new URL(req.url);
  const showCompleted = url.searchParams.get("showCompleted") === "1";
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const rows = await prisma.personFollowUp.findMany({
    where: {
      personId: id,
      deletedAt: null,
      ...(showCompleted
        ? { OR: [{ completedAt: null }, { completedAt: { gte: cutoff } }] }
        : { completedAt: null }),
    },
    orderBy: [{ completedAt: "asc" }, { dueAt: "asc" }],
    take: 100,
  });
  return NextResponse.json({ ok: true, followUps: rows });
}

async function POST_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  let raw: CreateBody;
  try {
    raw = (await req.json()) as CreateBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const loaded = await loadOwnedPerson(id, user.tenantId);
  if ("error" in loaded) {
    return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  }

  const title = trim(raw.title);
  const type = trim(raw.type, 40) ?? "note";
  const dueAt = parseDate(raw.dueAt);
  const recurringDays = parseRecurring(raw.recurringDays);

  if (!title) {
    return NextResponse.json(
      { ok: false, error: "title is required." },
      { status: 400 },
    );
  }
  if (!dueAt) {
    return NextResponse.json(
      { ok: false, error: "dueAt must be a valid ISO date." },
      { status: 400 },
    );
  }

  try {
    const created = await prisma.personFollowUp.create({
      data: {
        tenantId: user.tenantId,
        personId: id,
        title,
        type,
        dueAt,
        recurringDays,
        createdBy: user.id ?? null,
      },
    });
    await logPersonTouch({
      personId: id,
      tenantId: user.tenantId,
      type: "note",
      description: `Follow-up created: ${title}`,
      metadata: {
        followUpId: created.id,
        followUpType: type,
        dueAt: dueAt.toISOString(),
      },
    });
    return NextResponse.json({ ok: true, followUp: created });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id]/followups" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to create follow-up" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
