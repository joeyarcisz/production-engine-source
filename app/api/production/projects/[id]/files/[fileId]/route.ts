// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/files/[fileId]/route.ts behind the
// withTenantRoute seam.
//
// CLONE-NOTE (donor PATCH restored with module 6): the donor's PATCH sets
// proposal-role directives on a file's notes via lib/project-proposal-artifacts
// (source / asset mapping for the generated proposal page). This note used to
// say that lib and the proposal surface were not in the twin, so PATCH was
// trimmed and Next returned 405. Module 6 landed and brought both; PATCH is
// exported below, the Files tab calls it, and /app/production/projects/[id]/
// proposal renders from it. DELETE below is the donor's.
import { NextResponse } from "next/server";
import { deleteOwnedUpload } from "@/lib/private-blob-ownership";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  clearProposalFileDirective,
  readProposalFileDirective,
  setProposalAssetDirective,
  setProposalSourceDirective,
} from "@/lib/project-proposal-artifacts";
import { requireTenant } from "@/lib/tenant-context";

type ProposalRole = "source" | "asset" | "none";

function proposalRole(value: unknown): ProposalRole | null {
  return value === "source" || value === "asset" || value === "none" ? value : null;
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id, fileId } = await params;
    const body = await request.json() as { proposalRole?: unknown; assetPath?: unknown };
    const role = proposalRole(body.proposalRole);
    if (!role) return NextResponse.json({ error: "proposalRole must be source, asset, or none" }, { status: 400 });
    const file = await prisma.projectFile.findFirst({ where: { id: fileId, projectId: id }, select: { id: true, notes: true } });
    if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

    let nextNotes: string | null;
    if (role === "source") {
      const files = await prisma.projectFile.findMany({ where: { projectId: id }, select: { id: true, notes: true } });
      await prisma.$transaction(files.filter((candidate) => candidate.id !== fileId && readProposalFileDirective(candidate.notes)?.kind === "source").map((candidate) => prisma.projectFile.update({ where: { id: candidate.id }, data: { notes: clearProposalFileDirective(candidate.notes) } })));
      nextNotes = setProposalSourceDirective(file.notes);
    } else if (role === "asset") {
      nextNotes = setProposalAssetDirective(file.notes, typeof body.assetPath === "string" ? body.assetPath : "");
      if (!nextNotes) return NextResponse.json({ error: "assetPath must be a relative proposal asset path" }, { status: 400 });
    } else nextNotes = clearProposalFileDirective(file.notes);

    const updated = await prisma.projectFile.update({ where: { id: fileId }, data: { notes: nextNotes } });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/files/[fileId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { id, fileId } = await params;
    const file = await prisma.projectFile.findFirst({
      where: { id: fileId, projectId: id },
    });
    if (!file) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Deletes the bytes only when this workspace reserved them. A pasted
    // link, an older file or another workspace's file keeps its bytes, and
    // only the row goes.
    await deleteOwnedUpload(requireTenant().tenantId, file.blobUrl);
    await prisma.projectFile.delete({ where: { id: fileId } });
    // Gives back the storage this upload reserved, once the file is confirmed gone.
    await releaseUploadStorage(requireTenant().tenantId, file.blobUrl);

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: id,
        type: "file_deleted",
        message: `Production removed ${file.fileName}`,
        forAdmin: false,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/files/[fileId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);
export const PATCH = withTenantRoute(PATCH_inner);
