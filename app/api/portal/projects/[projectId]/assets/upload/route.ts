import { withPortalRoute } from "@/lib/portal-route";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { linkedUploadHref } from "@/lib/private-blob-paths";
import { prisma } from "@/lib/prisma";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "@/lib/portal-types";
import { logError } from "@/lib/logger";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await params;

  try {
    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
      body,
      request,
      // Portal assets render as plain links, so they are linked uploads.
      kind: "linked",
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const session = await getClientSession();
        if (!session) throw new Error("Unauthorized");
        if (!(await hasProjectAccess(projectId))) throw new Error("Forbidden");

        const parsedPayload = clientPayload ? JSON.parse(clientPayload) : null;
        const stage = parsedPayload?.stage ?? null;
        if (!stage) throw new Error("Stage is required");

        // The asset lands in the private store and is stored as its
        // same-origin link (lib/private-blob-paths.ts), which consumers
        // render as <a href>. Anyone holding the link can read it, as with
        // the public Blob URL it replaces; the path carries a random id.
        //
        // onUploadCompleted runs from the Blob completion webhook with no
        // session or AsyncLocalStorage context, so tenantId is captured
        // here (hasProjectAccess/getClientSession entered the scope above)
        // for that callback to re-enter explicitly (w9 route precedent).
        return {
          allowedContentTypes: ALLOWED_FILE_TYPES,
          maximumSizeInBytes: MAX_FILE_SIZE,
          tokenPayload: JSON.stringify({
            projectId,
            tenantId: requireTenant().tenantId,
            stage,
            fileSize: parsedPayload?.fileSize ?? 0,
            uploadedBy: "client",
            uploadedByName: session.type === "user" ? session.user.name : "Guest",
          }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        if (!tokenPayload) return;
        const payload = JSON.parse(tokenPayload);
        if (!payload?.tenantId || typeof payload.tenantId !== "string") {
          throw new Error("Missing tenant in upload token payload");
        }

        // onUploadCompleted runs in a webhook callback with no auth or
        // AsyncLocalStorage context. tenantId is captured in the token
        // payload at upload-start time; enter the scope explicitly so the
        // scoped client stamps and verifies the writes (w9 route precedent).
        await withTenant({ tenantId: payload.tenantId }, async () => {
          // The ownership check ran in onBeforeGenerateToken, a DIFFERENT
          // callback that does not execute here. `payload.projectId` is the
          // id this route minted and Blob signed, but @vercel/blob falls
          // back to the CLIENT's payload when tokenPayload is absent, so
          // re-prove it in the tenant the write actually runs in. One query
          // in a webhook.
          await assertRelationTenantOrThrow(prisma.project, payload.projectId, "Project");

          await prisma.portalAsset.create({
            data: {
              tenantId: payload.tenantId,
              projectId: payload.projectId,
              stage: payload.stage,
              fileName: blob.pathname.split("/").pop() || blob.pathname,
              fileSize: payload.fileSize ?? 0,
              fileType: blob.contentType || "application/octet-stream",
              blobUrl: linkedUploadHref(blob.pathname),
              uploadedBy: payload.uploadedBy,
              uploadedByName: payload.uploadedByName,
            },
          });

          await prisma.portalNotification.create({
            data: {
              tenantId: payload.tenantId,
              projectId: payload.projectId,
              type: "asset_uploaded",
              message: `${payload.uploadedByName} uploaded a file to ${payload.stage}`,
              forAdmin: true,
            },
          });

          // RM Phase 1.5: when the client uploads, log it on their own
          // contact card. The client owns the upload, so the activity
          // belongs on the Contact that represents them.
          try {
            const project = await prisma.project.findFirst({
              where: { id: payload.projectId },
              select: { contactId: true },
            });
            if (project?.contactId) {
              await prisma.activity.create({
                data: {
                  tenantId: payload.tenantId,
                  type: "note",
                  description: `${payload.uploadedByName} uploaded asset to ${payload.stage}`,
                  projectId: payload.projectId,
                  contactId: project.contactId,
                  metadata: {
                    blobUrl: linkedUploadHref(blob.pathname),
                    stage: payload.stage,
                    uploadedBy: payload.uploadedBy,
                  },
                },
              });
            }
          } catch (activityErr) {
            logError(
              { route: "POST /api/portal/[id]/assets/upload (activity)" },
              activityErr,
            );
          }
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
    logError({ route: "POST /api/portal/[id]/assets/upload" }, err);
    // handleUpload throws Error("Unauthorized"|"Forbidden"|"Stage is
    // required") for client mistakes, and Vercel-Blob / Prisma errors
    // for server faults. Map the known strings to their status codes;
    // everything else surfaces as a generic 500 so raw provider text
    // never reaches the portal UI.
    const message = err instanceof Error ? err.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (message === "Forbidden") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (message === "Stage is required") {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withPortalRoute(POST_inner);
