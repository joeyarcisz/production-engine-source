import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { collectProposalAssetReferences, findProposalSourceFile, rewriteProposalAssetReferences } from "@/lib/project-proposal-artifacts";
import { applyProposalNonce, readProposalBlob } from "@/lib/project-proposal-serve";

export const dynamic = "force-dynamic";
async function GET_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const { id } = await params;
    const project = await prisma.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const files = await prisma.projectFile.findMany({ where: { projectId: id }, select: { id: true, fileName: true, fileType: true, blobUrl: true, notes: true, uploadedBy: true }, orderBy: { createdAt: "desc" } });
    const sourceFile = findProposalSourceFile(files);
    if (!sourceFile) return NextResponse.json({ error: "Proposal source file not found" }, { status: 404 });
    const source = await readProposalBlob(sourceFile.blobUrl, request.url);
    if (source === null) return NextResponse.json({ error: "Proposal source file unavailable" }, { status: 502 });
    const nonce = (await headers()).get("x-nonce");
    let html = applyProposalNonce(source, nonce);
    html = rewriteProposalAssetReferences(html, collectProposalAssetReferences(files).map(({ file, path }) => ({ path, href: `/api/production/projects/${id}/files/${file.id}/content` })));
    return new NextResponse(html, { headers: { "Cache-Control": "private, no-store, no-cache, max-age=0, must-revalidate", "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow, noarchive" } });
  } catch (error) {
    logError({ route: "GET /app/production/projects/[id]/proposal" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
