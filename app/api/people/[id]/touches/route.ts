import { withTenantRoute } from "@/lib/route-tenant";
/**
 * RM Phase 1: manual touch logger.
 *
 * POST writes one Activity row for a Person via the centralized
 * logPersonTouch helper. Body: { type, description }. The type maps to the
 * ActivityType enum (note / email_sent / email_received / call / meeting).
 * "imessage" is stored as a note with imessage metadata so the timeline can
 * render the actual channel without adding a new enum value.
 * Unknown types fall back to "note".
 */
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logPersonTouch } from "@/lib/people/log-touch";
import { logError } from "@/lib/logger";
import { IMESSAGE_TOUCH_ACTION, IMESSAGE_TOUCH_CHANNEL } from "@/lib/imessage-touchpoints";
import type { Prisma } from "@prisma/client";

type ActivityType = Prisma.ActivityCreateInput["type"];

const ALLOWED: ActivityType[] = [
  "note",
  "email_sent",
  "email_received",
  "call",
  "meeting",
];

interface PostBody {
  type?: unknown;
  description?: unknown;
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

  let raw: PostBody;
  try {
    raw = (await req.json()) as PostBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const person = await prisma.person.findFirst({
    where: { id },
    select: { id: true, tenantId: true, deletedAt: true },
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

  const typeRaw =
    typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  const isImessage = typeRaw === "imessage";
  const type = !isImessage && (ALLOWED as string[]).includes(typeRaw)
    ? (typeRaw as ActivityType)
    : "note";

  const description =
    typeof raw.description === "string" ? raw.description.trim() : "";
  if (!description) {
    return NextResponse.json(
      { ok: false, error: "description is required." },
      { status: 400 },
    );
  }

  try {
    await logPersonTouch({
      personId: id,
      tenantId: user.tenantId,
      type,
      description: description.slice(0, 500),
      metadata: isImessage
        ? {
            manual: true,
            action: IMESSAGE_TOUCH_ACTION,
            channel: IMESSAGE_TOUCH_CHANNEL,
          }
        : { manual: true },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id]/touches" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to log touch" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
