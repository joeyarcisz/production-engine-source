import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { privateBlobAuth } from "@/lib/private-blob";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { collectProposalAssetReferences, findProposalSourceFile, rewriteProposalAssetReferences } from "@/lib/project-proposal-artifacts";

export const dynamic = "force-dynamic";
function escapeAttribute(value: string) { return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"); }
function applyProposalNonce(html: string, nonce: string | null): string {
  if (!nonce) return html;
  const safe = escapeAttribute(nonce);
  return html.replace(/<style(?![^>]*\bnonce=)([^>]*)>/gi, `<style nonce="${safe}"$1>`).replace(/<script(?![^>]*\bnonce=)(?![^>]*\bsrc=)([^>]*)>/gi, `<script nonce="${safe}"$1>`);
}

async function readProposalBlob(blobUrl: string): Promise<string | null> {
  try {
    const result = await get(blobUrl, { access: "private", ...(await privateBlobAuth()) });
    if (!result || result.statusCode === 304) return null;
    return new Response(result.stream).text();
  } catch {
    const response = await fetch(blobUrl, { cache: "no-store" });
    return response.ok ? response.text() : null;
  }
}

async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const { id } = await params;
    const project = await prisma.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const files = await prisma.projectFile.findMany({ where: { projectId: id }, select: { id: true, fileName: true, fileType: true, blobUrl: true, notes: true }, orderBy: { createdAt: "desc" } });
    const sourceFile = findProposalSourceFile(files);
    if (!sourceFile) return NextResponse.json({ error: "Proposal source file not found" }, { status: 404 });
    const source = await readProposalBlob(sourceFile.blobUrl);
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
