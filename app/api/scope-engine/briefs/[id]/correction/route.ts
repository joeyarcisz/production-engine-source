import { withTenantRoute } from "@/lib/route-tenant";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { formatZodError } from "@/lib/validations";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const CorrectionSchema = z.object({
  notes: z.string().trim().min(10).max(5000),
});

interface CorrectionHistoryEntry {
  id: string;
  notes: string;
  createdAt: string;
  createdById: string | null;
}

function normalizeHistory(value: Prisma.JsonValue | null): CorrectionHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return null;
      }
      const record = entry as Record<string, unknown>;
      return {
        id: typeof record.id === "string" ? record.id : randomUUID(),
        notes: typeof record.notes === "string" ? record.notes : "",
        createdAt:
          typeof record.createdAt === "string"
            ? record.createdAt
            : new Date().toISOString(),
        createdById:
          typeof record.createdById === "string" ? record.createdById : null,
      };
    })
    .filter((entry): entry is CorrectionHistoryEntry => entry !== null)
    .filter((entry) => entry.notes.trim().length > 0);
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;
  const { id } = await params;

  try {
    const closedRefusal = await refuseIfBriefProjectClosed(id, "correct its scope");
    if (closedRefusal) return closedRefusal;

    const body = CorrectionSchema.parse(await request.json());
    const brief = await prisma.brief.findFirst({
      where: { id },
      select: {
        id: true,
        status: true,
        projectId: true,
        opportunityId: true,
        scopeCorrectionHistory: true,
      },
    });

    if (!brief) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const now = new Date();
    const history = normalizeHistory(brief.scopeCorrectionHistory);
    const nextEntry: CorrectionHistoryEntry = {
      id: randomUUID(),
      notes: body.notes,
      createdAt: now.toISOString(),
      createdById: user.id,
    };
    const nextHistory = [nextEntry, ...history].slice(0, 20);

    const updated = await prisma.brief.update({
      where: { id },
      data: {
        scopeCorrectionNotes: body.notes,
        scopeCorrectionAt: now,
        scopeCorrectionHistory: nextHistory as unknown as Prisma.InputJsonValue,
        ...(brief.status === "ready" ? { status: "draft" as const } : {}),
      },
      select: {
        id: true,
        status: true,
        scopeCorrectionNotes: true,
        scopeCorrectionAt: true,
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Added scope correction feedback",
        metadata: { action: "scope_correction", briefId: id },
        ...(brief.opportunityId ? { opportunityId: brief.opportunityId } : {}),
        ...(brief.projectId ? { projectId: brief.projectId } : {}),
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/correction activity" },
        activityError,
      );
    }

    return NextResponse.json({ ok: true, correction: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/scope-engine/briefs/[id]/correction" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
