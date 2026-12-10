import { withPortalRoute } from "@/lib/portal-route";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { prisma } from "@/lib/prisma";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "@/lib/portal-types";
import { logError } from "@/lib/logger";
import { clearProposalFileDirective } from "@/lib/project-proposal-artifacts";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;
    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
        body,
        request,
        onBeforeGenerateToken: async (_pathname, clientPayload) => {
          const session = await getClientSession();
          if (!session) throw new Error("Unauthorized");
          if (!(await hasProjectAccess(projectId))) throw new Error("Forbidden");

          const parsed = clientPayload ? JSON.parse(clientPayload) : {};
          if (!parsed.category) throw new Error("Category is required");

          const clientName = session.type === "user" ? session.user.name : "Guest";

          // hasProjectAccess set tenant context, so this read is auto-scoped.
          // Capture tenantId in the token payload for the webhook callback,
          // which runs in a separate async chain with no auth context.
          const project = await prisma.project.findFirst({
            where: { id: projectId },
            select: { tenantId: true },
          });
          if (!project) throw new Error("Project not found");

          // SEC P0-2: portal project files (treatments, deal references,
          // contracts) land in the private store (lib/private-blob-upload.ts)
          // under a pathname with a random id. The portal viewer reads them
          // through /api/portal/projects/[projectId]/files/[fileId]/
          // content; the admin viewer reads them through
          // /api/production/projects/[id]/files/[fileId]/content. Both
          // proxy the blob via the server-side @vercel/blob get() so
          // the underlying blob URL is never exposed.
          return {
            allowedContentTypes: ALLOWED_FILE_TYPES,
            maximumSizeInBytes: MAX_FILE_SIZE,
            tokenPayload: JSON.stringify({
              projectId,
              tenantId: project.tenantId,
              category: parsed.category,
              // A client's note can never mark a file as the team's proposal.
              notes:
                typeof parsed.notes === "string"
                  ? clearProposalFileDirective(parsed.notes)
                  : null,
              fileSize: parsed.fileSize || 0,
              uploadedBy: "client",
              uploadedByName: clientName,
            }),
          };
        },
        onUploadCompleted: async ({ blob, tokenPayload }) => {
          if (!tokenPayload) return;
          const payload = JSON.parse(tokenPayload);
          if (!payload?.tenantId || typeof payload.tenantId !== "string") {
            throw new Error("Missing tenant in upload token payload");
          }

          // The Blob completion webhook carries no session and no tenant
          // scope, so every scoped read and write below used to throw and no
          // file was ever saved. tenantId was captured in the signed token
          // payload at upload start; enter it here, as the assets route does.
          await withTenant({ tenantId: payload.tenantId }, async () => {
            // The ownership check ran in onBeforeGenerateToken, a DIFFERENT
            // callback that does not execute here. `payload.projectId` is the
            // id this route minted and Blob signed, but @vercel/blob falls
            // back to the CLIENT's payload when tokenPayload is absent, so
            // re-prove it in the tenant the write actually runs in.
            await assertRelationTenantOrThrow(prisma.project, payload.projectId, "Project");

            await prisma.projectFile.create({
              data: {
                tenantId: payload.tenantId,
                projectId: payload.projectId,
                category: payload.category,
                fileName: blob.pathname.split("/").pop() || blob.pathname,
                fileSize: payload.fileSize,
                fileType: blob.contentType || "application/octet-stream",
                blobUrl: blob.url,
                uploadedBy: "client",
                uploadedByName: payload.uploadedByName,
                notes:
                  typeof payload.notes === "string"
                    ? clearProposalFileDirective(payload.notes)
                    : null,
              },
            });

            await prisma.portalNotification.create({
              data: {
                tenantId: requireTenant().tenantId,
                projectId: payload.projectId,
                type: "file_uploaded",
                message: `${payload.uploadedByName} uploaded ${blob.pathname.split("/").pop() || "a file"}`,
                forAdmin: true,
              },
            });
          });
        },
      });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    // A workspace out of storage (lib/billing/usage-caps.ts), or an upload
    // onto a pathname already taken (lib/private-blob-ownership.ts), hears why.
    if (error instanceof UsageCapError || error instanceof UploadPathTakenError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/portal/projects/[projectId]/files/upload" }, error);
    // handleUpload throws Error("Unauthorized"|"Forbidden"|"Category
    // is required"|"Project not found") for client mistakes, and
    // throws Vercel-Blob / Prisma errors for server faults. Map the
    // auth-related strings to their proper status codes; everything
    // else surfaces as 500 so Vercel Logs catches it.
    const message = error instanceof Error ? error.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (message === "Forbidden" || message === "Project not found") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (message === "Category is required") {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withPortalRoute(POST_inner);
