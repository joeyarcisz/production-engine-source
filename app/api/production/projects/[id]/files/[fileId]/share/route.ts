/**
 * Mint and revoke no-login links to one project file.
 *
 * The donor has no equivalent: there, the file's cuid is already the link, so
 * there is nothing to create and nothing to take back. lib/project-file-share.ts
 * says why PE does not copy that.
 *
 * GET lists this file's links so a producer can see what is still open, who it
 * was for, and whether anyone opened it. DELETE revokes one. Revoking is the
 * reason the table exists: a client forwards a rough cut to a brand contact who
 * forwards it again, and the producer needs a way to close the door that is not
 * deleting the file out of the project.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { buildShareUrl } from "@/lib/share-tokens";
import {
  PROJECT_FILE_SHARE_EXPIRY_OPTIONS,
  generateProjectFileShareToken,
  projectFileShareExpiry,
  projectFileShareState,
} from "@/lib/project-file-share";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string; fileId: string }> };

const createSchema = z
  .object({
    label: z.string().trim().max(200).optional(),
    recipientName: z.string().trim().max(200).optional(),
    expiry: z
      .enum(PROJECT_FILE_SHARE_EXPIRY_OPTIONS as unknown as [string, ...string[]])
      .default("30d"),
  })
  .strict();

/** The file, only if it belongs to this project and this workspace. */
async function findFile(projectId: string, fileId: string) {
  return prisma.projectFile.findFirst({
    where: { id: fileId, projectId },
    select: { id: true, fileName: true },
  });
}

function shareView(
  share: {
    id: string;
    token: string;
    label: string | null;
    recipientName: string | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    viewCount: number;
    lastViewedAt: Date | null;
    createdAt: Date;
  },
  request: Request,
) {
  return {
    id: share.id,
    url: buildShareUrl("f", share.token, request),
    label: share.label,
    recipientName: share.recipientName,
    expiresAt: share.expiresAt?.toISOString() ?? null,
    revokedAt: share.revokedAt?.toISOString() ?? null,
    state: projectFileShareState(share),
    viewCount: share.viewCount,
    lastViewedAt: share.lastViewedAt?.toISOString() ?? null,
    createdAt: share.createdAt.toISOString(),
  };
}

const SHARE_SELECT = {
  id: true,
  token: true,
  label: true,
  recipientName: true,
  expiresAt: true,
  revokedAt: true,
  viewCount: true,
  lastViewedAt: true,
  createdAt: true,
} as const;

async function GETInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, fileId } = await params;
  const file = await findFile(id, fileId);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const shares = await prisma.projectFileShare.findMany({
    where: { projectFileId: fileId },
    orderBy: { createdAt: "desc" },
    select: SHARE_SELECT,
  });
  return NextResponse.json({ shares: shares.map((share) => shareView(share, request)) });
}

async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, fileId } = await params;
  const file = await findFile(id, fileId);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid share") },
      { status: 400 },
    );
  }

  const share = await prisma.projectFileShare.create({
    data: {
      tenantId: auth.tenantId,
      projectFileId: file.id,
      token: generateProjectFileShareToken(),
      label: parsed.data.label || null,
      recipientName: parsed.data.recipientName || null,
      createdByUserId: auth.id,
      expiresAt: projectFileShareExpiry(
        parsed.data.expiry as "7d" | "30d" | "90d" | "never",
      ),
    },
    select: SHARE_SELECT,
  });
  return NextResponse.json({ share: shareView(share, request) }, { status: 201 });
}

async function DELETEInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, fileId } = await params;
  const shareId = new URL(request.url).searchParams.get("shareId");
  if (!shareId) {
    return NextResponse.json({ error: "shareId is required" }, { status: 400 });
  }
  const file = await findFile(id, fileId);
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });

  // Scoped to the file as well as the share, so a share id from another file
  // cannot be revoked through this project's URL. Already-revoked links stay
  // at their original timestamp: when the door closed is the fact worth having.
  const revoked = await prisma.projectFileShare.updateMany({
    where: { id: shareId, projectFileId: file.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (revoked.count === 0) {
    return NextResponse.json(
      { error: "That link was already revoked or does not belong to this file." },
      { status: 404 },
    );
  }
  return NextResponse.json({ revoked: true });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
