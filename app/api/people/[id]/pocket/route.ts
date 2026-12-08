import { withTenantRoute } from "@/lib/route-tenant";
/**
 * RM Phase 1: Pocket fields PATCH.
 *
 * The Pocket section on the contact card lets producers store four short
 * free-text strings for personal context: family, interests, prefs, hook.
 * This endpoint accepts a partial update of any subset and writes an
 * Activity row so the change shows up on the relationship timeline.
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logPersonTouch } from "@/lib/people/log-touch";
import { logError } from "@/lib/logger";

interface PocketBody {
  pocketFamily?: unknown;
  pocketInterests?: unknown;
  pocketPrefs?: unknown;
  pocketHook?: unknown;
}

function trimOrNull(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const v = raw.trim();
  return v.length === 0 ? null : v;
}

async function PATCH_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  let raw: PocketBody;
  try {
    raw = (await req.json()) as PocketBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const person = await prisma.person.findFirst({
    where: { id },
    select: { id: true, tenantId: true, displayName: true, deletedAt: true },
  });
  if (!person) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }
  if (person.tenantId !== user.tenantId) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (person.deletedAt) {
    return NextResponse.json({ ok: false, error: "Archived" }, { status: 410 });
  }

  const data: Record<string, string | null> = {};
  const family = trimOrNull(raw.pocketFamily);
  const interests = trimOrNull(raw.pocketInterests);
  const prefs = trimOrNull(raw.pocketPrefs);
  const hook = trimOrNull(raw.pocketHook);
  if (family !== undefined) data.pocketFamily = family;
  if (interests !== undefined) data.pocketInterests = interests;
  if (prefs !== undefined) data.pocketPrefs = prefs;
  if (hook !== undefined) data.pocketHook = hook;

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  try {
    await prisma.person.update({ where: { id }, data });
    await logPersonTouch({
      personId: id,
      tenantId: user.tenantId,
      type: "updated",
      description: `Pocket updated: ${Object.keys(data).join(", ")}`,
      metadata: { fields: Object.keys(data) },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "PATCH /api/people/[id]/pocket" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to update relationship notes" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
