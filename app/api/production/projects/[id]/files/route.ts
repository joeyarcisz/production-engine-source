// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/files/route.ts verbatim behind the
// withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { PROJECT_FILE_CATEGORIES } from "@/lib/portal-types";
import { requireTenant } from "@/lib/tenant-context";
import { checkStoredUrl, REFUSED_STORED_URL_MESSAGE } from "@/lib/private-blob-ownership";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { id } = await params;
    const files = await prisma.projectFile.findMany({
      where: { projectId: id },
      orderBy: [{ category: "asc" }, { createdAt: "desc" }],
    });
    return NextResponse.json(files);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/files" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const body = await request.json();

    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    if (!rawUrl) {
      return NextResponse.json({ error: "url is required" }, { status: 400 });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return NextResponse.json({ error: "url must be a valid URL" }, { status: 400 });
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      return NextResponse.json({ error: "url must start with http or https" }, { status: 400 });
    }

    // A pasted link to one of the private store's uploads must be an upload
    // this workspace reserved; the file routes stream it with the store's
    // own credentials.
    if ((await checkStoredUrl(requireTenant().tenantId, rawUrl)) === "refused") {
      return NextResponse.json({ error: REFUSED_STORED_URL_MESSAGE }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const allowedCategories = new Set(PROJECT_FILE_CATEGORIES.map((category) => category.value));
    const category = allowedCategories.has(body.category) ? body.category : "OTHER";
    const fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : parsedUrl.hostname;

    const file = await prisma.projectFile.create({
      data: {
        tenantId: auth.tenantId,
        projectId: id,
        category,
        fileName,
        fileSize: 0,
        fileType: "text/uri-list",
        blobUrl: rawUrl,
        // "producer" is the debranded producer-side marker on ProjectFile rows; the
        // twin keeps the wire value (lib/portal-types types it) so the tab's
        // Team/Client badge logic copies verbatim.
        uploadedBy: "producer",
        uploadedByName: auth.name || "Producer",
        notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null,
      },
    });

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: id,
        type: "file_uploaded",
        message: `${file.uploadedByName} linked ${file.fileName}`,
        forAdmin: false,
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Linked project reference "${file.fileName}"`,
        projectId: id,
        metadata: { category, url: rawUrl },
      });
    } catch (activityError) {
      logError({ route: "POST /api/production/projects/[id]/files (activity)" }, activityError);
    }

    return NextResponse.json(file, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/files" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
