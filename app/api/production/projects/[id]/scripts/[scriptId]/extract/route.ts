import { JevGateRefusal } from "@/lib/ai/jev-scope-review";
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import {
  extractLocationsFromScript,
  extractShotListFromScript,
  extractTalentFromScript,
  extractVoFromScript,
} from "@/lib/assistant-script";
import type { Prisma } from "@prisma/client";

export const maxDuration = 300;

interface RouteContext {
  params: Promise<{ id: string; scriptId: string }>;
}

type ExtractKind = "shotlist" | "locations" | "talent" | "vo";

async function POST_inner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id, scriptId } = await params;
    const body = await request.json().catch(() => ({}));
    const kind = body.kind as ExtractKind | undefined;
    if (!kind || !["shotlist", "locations", "talent", "vo"].includes(kind)) {
      return NextResponse.json(
        { error: "kind must be one of: shotlist, locations, talent, vo" },
        { status: 400 },
      );
    }

    const script = await prisma.script.findFirst({
      where: { id: scriptId, projectId: id },
      select: {
        id: true,
        tenantId: true,
        projectId: true,
        version: true,
        title: true,
      },
    });
    if (!script) {
      return NextResponse.json({ error: "Script not found" }, { status: 404 });
    }
    const sourceTag = `extracted_from_script_v${script.version}`;

    if (kind === "shotlist") {
      const { runId, output } = await extractShotListFromScript(scriptId);
      let createdShotLists = 0;
      let createdShots = 0;
      for (const scene of output.scenes) {
        const shotList = await prisma.shotList.create({
          data: {
            tenantId: script.tenantId,
            projectId: id,
            title: `Scene ${scene.sceneNumber}: ${scene.description.slice(0, 80)}`,
            sceneNumber: scene.sceneNumber,
            description: scene.description,
          },
        });
        createdShotLists++;
        for (const [index, shot] of scene.shots.entries()) {
          await prisma.shot.create({
            data: {
              tenantId: script.tenantId,
              shotListId: shotList.id,
              shotNumber: shot.shotNumber,
              size: shot.size ?? null,
              movement: shot.movement ?? null,
              angle: shot.angle ?? null,
              lens: shot.lens ?? null,
              description: shot.description,
              estimatedDuration: shot.estimatedDuration ?? null,
              sortOrder: index,
            },
          });
          createdShots++;
        }
      }
      await safelyLog(
        id,
        `AP extracted ${createdShots} shots across ${createdShotLists} scenes from script v${script.version}`,
        { runId },
      );
      return NextResponse.json({
        runId,
        kind,
        summary: { shotLists: createdShotLists, shots: createdShots },
      });
    }

    if (kind === "locations") {
      const { runId, output } = await extractLocationsFromScript(scriptId);
      let created = 0;
      let linked = 0;
      for (const loc of output.locations) {
        const kindLabel =
          loc.kind === "INT"
            ? "Interior"
            : loc.kind === "EXT"
              ? "Exterior"
              : null;
        const notes = [
          kindLabel,
          loc.description ?? null,
          loc.amenities?.length
            ? `Amenities: ${loc.amenities.join(", ")}`
            : null,
          `Source: ${sourceTag}`,
        ]
          .filter(Boolean)
          .join(" · ");
        const location = await prisma.location.create({
          data: {
            tenantId: script.tenantId,
            name: loc.name,
            notes,
            source: sourceTag,
          },
        });
        created++;
        await prisma.projectLocation.create({
          data: {
            tenantId: script.tenantId,
            projectId: id,
            locationId: location.id,
            notes: sourceTag,
          },
        });
        linked++;
      }
      await safelyLog(
        id,
        `AP extracted ${linked} locations from script v${script.version}`,
        { runId },
      );
      return NextResponse.json({ runId, kind, summary: { created, linked } });
    }

    if (kind === "talent") {
      const { runId, output } = await extractTalentFromScript(scriptId);
      let created = 0;
      for (const role of output.roles) {
        const castMember = await prisma.castMember.create({
          data: {
            tenantId: script.tenantId,
            name: `TBD: ${role.roleName}`,
            notes: [
              role.description ?? null,
              role.approximateAge ? `Age cue: ${role.approximateAge}` : null,
              `Source: ${sourceTag}`,
            ]
              .filter(Boolean)
              .join("\n"),
            tags: sourceTag,
          },
        });
        await prisma.projectCast.create({
          data: {
            tenantId: script.tenantId,
            projectId: id,
            castMemberId: castMember.id,
            characterName: role.roleName,
            notes: role.description ?? null,
          },
        });
        created++;
      }
      await safelyLog(
        id,
        `AP extracted ${created} roles from script v${script.version}`,
        { runId },
      );
      return NextResponse.json({ runId, kind, summary: { created } });
    }

    // vo
    const { runId, output } = await extractVoFromScript(scriptId);
    await prisma.script.update({
      where: { id: scriptId },
      data: {
        voNeeded: output.voNeeded,
        voSections: output.sections as unknown as Prisma.InputJsonValue,
      },
    });
    await safelyLog(
      id,
      `AP extracted ${output.sections.length} VO sections from script v${script.version}`,
      { runId },
    );
    return NextResponse.json({
      runId,
      kind,
      summary: { sections: output.sections.length, voNeeded: output.voNeeded },
    });
  } catch (error) {
    logError(
      {
        route: "POST /api/production/projects/[id]/scripts/[scriptId]/extract",
      },
      error,
    );
    const creditResponse = creditExhaustionResponse(error, "operator");
    if (error instanceof JevGateRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (creditResponse) return creditResponse;
    // Extraction failures can carry raw AI-provider or DB internals; the
    // detail is in Vercel Logs via logError above, the browser gets
    // authored copy only.
    return NextResponse.json(
      {
        error:
          "The extraction did not complete. Make sure the script has content and try again.",
      },
      { status: 500 },
    );
  }
}

async function safelyLog(
  projectId: string,
  description: string,
  metadata: Record<string, unknown>,
) {
  try {
    await logActivity({
      type: "created",
      description,
      projectId,
      metadata: metadata as Prisma.InputJsonValue,
    });
  } catch (logErr) {
    logError({ route: "scripts/extract logActivity" }, logErr);
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
