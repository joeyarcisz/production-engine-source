// Review space: the browser-direct upload handshake for a new deliverable
// version, into the private store (lib/private-blob-upload.ts).
import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { withTenant } from "@/lib/tenant-context";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { REVIEW_VIDEO_TYPES, isReviewVideoType, isReviewFrameRate } from "@/lib/review-space";
import { MAX_FILE_SIZE } from "@/lib/portal-types";
import { createVersion } from "@/lib/review-space-server";
import { logError } from "@/lib/logger";
import { assertRelationTenant } from "@/lib/admin-auth";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> },
) {
  const { id, delId: deliverableId } = await params;

  // Set inside onBeforeGenerateToken and read in the catch below, so a closed
  // job answers its own 409 instead of the generic 500 that error would
  // otherwise fall through to.
  let closedRefusal: NextResponse | null = null;

  try {
    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
      body,
      request,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        const authError = await authorizeRequest();
        if (authError) throw new Error("Unauthorized");

        const adminUser = await getSessionUserFromRequest();
        if (!adminUser) throw new Error("Unauthorized");

        const ownershipError = await assertProjectTenant(id, adminUser.tenantId);
        if (ownershipError) throw new Error("Project not found");

        closedRefusal = await refuseIfProjectClosed(id, "upload a new version");
        if (closedRefusal) throw new Error("Project closed");

        const deliverable = await prisma.deliverable.findFirst({
          where: { id: deliverableId, projectId: id },
          select: { id: true },
        });
        if (!deliverable) throw new Error("Deliverable not found");

        const parsed = clientPayload ? JSON.parse(clientPayload) : {};
        const { fileName, contentType, sizeBytes, durationMs, frameRate, width, height } = parsed;

        if (typeof fileName !== "string" || !fileName) throw new Error("File name is required");
        if (!isReviewVideoType(contentType)) throw new Error("Unsupported video type");
        if (!isReviewFrameRate(frameRate)) throw new Error("Unsupported frame rate");

        return {
          allowedContentTypes: [...REVIEW_VIDEO_TYPES],
          maximumSizeInBytes: MAX_FILE_SIZE,
          tokenPayload: JSON.stringify({
            tenantId: adminUser.tenantId,
            deliverableId,
            fileName,
            contentType,
            sizeBytes: typeof sizeBytes === "number" ? sizeBytes : null,
            durationMs: Number.isInteger(durationMs) ? durationMs : null,
            frameRate,
            width: typeof width === "number" ? width : null,
            height: typeof height === "number" ? height : null,
            uploadedByUserId: adminUser.id,
            uploadedByName: adminUser.name || "Producer",
          }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        if (!tokenPayload) return;
        const payload = JSON.parse(tokenPayload);

        await withTenant({ tenantId: payload.tenantId }, async () => {
          // The payload was signed at upload start, but the webhook has no
          // session, so the deliverable is re-checked inside the tenant scope.
          const denied = await assertRelationTenant(prisma.deliverable, payload.deliverableId);
          if (denied) {
            logError({ route: "review/versions", deliverableId: payload.deliverableId }, "Review upload finished for a deliverable outside its tenant");
            return;
          }
          await createVersion({
            deliverableId: payload.deliverableId,
            fileName: payload.fileName,
            blobUrl: blob.url,
            contentType: payload.contentType,
            sizeBytes: payload.sizeBytes,
            durationMs: payload.durationMs,
            frameRate: payload.frameRate,
            width: payload.width,
            height: payload.height,
            uploadedByUserId: payload.uploadedByUserId,
            uploadedByName: payload.uploadedByName,
          });
        });
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (err) {
    // A workspace out of storage (lib/billing/usage-caps.ts), or an upload
    // onto a pathname already taken (lib/private-blob-ownership.ts), hears why.
    if (err instanceof UsageCapError || err instanceof UploadPathTakenError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    if (closedRefusal) return closedRefusal;
    logError(
      { route: "POST /api/production/projects/[id]/deliverables/[delId]/review/versions" },
      err,
    );
    const message = err instanceof Error ? err.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (message === "Project not found" || message === "Deliverable not found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (
      message === "File name is required" ||
      message === "Unsupported video type" ||
      message === "Unsupported frame rate"
    ) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);
