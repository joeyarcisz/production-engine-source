import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  buildShootDayCapturePack,
  capturePackFilenameBase,
  type CapturePackFormat,
} from "@/lib/shoot-day-capture";

function parseFormat(value: string | null): CapturePackFormat {
  if (
    value === "routing-csv" ||
    value === "sidecars-jsonl" ||
    value === "post-handoff-md"
  ) {
    return value;
  }
  return "json";
}

function downloadableResponse(
  body: string,
  filename: string,
  contentType: string,
) {
  return new Response(body, {
    headers: {
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    },
  });
}

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const format = parseFormat(searchParams.get("format"));

    const shotList = await prisma.shotList.findFirst({
      where: { id },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true, clientName: true } },
        scheduleDay: {
          select: {
            id: true,
            date: true,
            locationName: true,
            locationAddress: true,
          },
        },
        shots: {
          orderBy: { sortOrder: "asc" },
          include: { location: true },
        },
      },
    });

    if (!shotList) {
      return NextResponse.json(
        { error: "Shot list not found" },
        { status: 404 },
      );
    }

    const pack = buildShootDayCapturePack({
      id: shotList.id,
      projectId: shotList.projectId,
      title: shotList.title,
      sceneNumber: shotList.sceneNumber,
      description: shotList.description,
      workflowStatus: shotList.workflowStatus,
      workflowUpdatedAt: shotList.workflowUpdatedAt,
      project: {
        id: shotList.project.id,
        title: shotList.project.name,
        clientName: shotList.project.clientName,
      },
      scheduleDay: shotList.scheduleDay,
      shots: shotList.shots,
    });
    const filenameBase = capturePackFilenameBase(pack);

    if (format === "routing-csv") {
      return downloadableResponse(
        pack.routingCsv,
        `${filenameBase}_routing.csv`,
        "text/csv; charset=utf-8",
      );
    }

    if (format === "sidecars-jsonl") {
      return downloadableResponse(
        pack.sidecarJsonl,
        `${filenameBase}_sidecars.jsonl`,
        "application/x-ndjson; charset=utf-8",
      );
    }

    if (format === "post-handoff-md") {
      return downloadableResponse(
        pack.postHandoffMarkdown,
        `${filenameBase}_post_handoff.md`,
        "text/markdown; charset=utf-8",
      );
    }

    return downloadableResponse(
      JSON.stringify(pack, null, 2) + "\n",
      `${filenameBase}.json`,
      "application/json; charset=utf-8",
    );
  } catch (error) {
    logError(
      { route: "GET /api/production/shotlists/[id]/capture-pack" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
