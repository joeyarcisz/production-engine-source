/**
 * One localization row: read, correct, remove.
 *
 * Like AssetIdentifier this is a leaf: nothing holds a foreign key onto
 * LocalizationVariant and lib/release-readiness.ts does not consult it, so
 * the delete has no guard. See lib/traffic-guards.ts UNGUARDED_TRAFFIC_DELETES.
 *
 * `versionVariantId` is not in the PATCH schema, so nothing client-supplied
 * reaches a relation FK in the write.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { checkStoredUrl, REFUSED_STORED_URL_MESSAGE } from "@/lib/private-blob-ownership";

const UpdateSchema = z.object({
  language: z.string().trim().min(1).optional(),
  kind: z.string().trim().min(1).optional(),
  fileUrl: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      versionVariant: { select: { id: true, label: true, projectId: true } },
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
    const row = await prisma.localizationVariant.findFirst(loadArgs(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/localizations/[id]" }, error);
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
    const existing = await prisma.localizationVariant.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "correct a language version",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    // The file route streams fileUrl with the private store's credentials, so
    // a new value must be an upload this workspace reserved or an outside
    // link. Saving the row's current value again is always allowed.
    if (
      body.fileUrl &&
      body.fileUrl !== existing.fileUrl &&
      (await checkStoredUrl(auth.tenantId, body.fileUrl)) === "refused"
    ) {
      return NextResponse.json({ error: REFUSED_STORED_URL_MESSAGE }, { status: 400 });
    }

    const row = await prisma.localizationVariant.update({
      where: { id },
      data: {
        ...(body.language !== undefined ? { language: body.language } : {}),
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.fileUrl !== undefined ? { fileUrl: body.fileUrl } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated ${row.language} ${row.kind} on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "update_localization", localizationId: id },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/traffic/localizations/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/traffic/localizations/[id]" }, error);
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
    const existing = await prisma.localizationVariant.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "delete a language version",
    );
    if (closedRefusal) return closedRefusal;

    await prisma.localizationVariant.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted ${existing.language} ${existing.kind} from ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "delete_localization", localizationId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/localizations/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/localizations/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
