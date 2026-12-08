import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { withTenant } from "@/lib/tenant-context";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { linkedUploadHref } from "@/lib/private-blob-paths";
import { prisma } from "@/lib/prisma";
import { authorizeRequest, getSessionUser, assertProjectTenant, assertRelationTenantOrThrow } from "@/lib/admin-auth";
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
        const authError = await authorizeRequest();
        if (authError) throw new Error("Unauthorized");

        const adminUser = await getSessionUser();
        if (!adminUser) throw new Error("Unauthorized");

        // Cross-tenant guard (same precedent as
        // app/api/production/projects/[id]/files/upload): the route's
        // projectId is client-supplied and ends up as a relation FK on every
        // PortalAsset / PortalNotification / Activity row created below.
        // Without this a tenant-A admin could attach rows to tenant-B's
        // project by guessing its id, and the Activity write would then read
        // B's contactId straight off B's project row.
        const ownershipError = await assertProjectTenant(projectId, adminUser.tenantId);
        if (ownershipError) throw new Error("Project not found");

        const parsedPayload = clientPayload ? JSON.parse(clientPayload) : null;
        const stage = parsedPayload?.stage ?? null;
        if (!stage) throw new Error("Stage is required");

        return {
          allowedContentTypes: ALLOWED_FILE_TYPES,
          maximumSizeInBytes: MAX_FILE_SIZE,
          tokenPayload: JSON.stringify({
            projectId,
            tenantId: adminUser.tenantId,
            stage,
            fileSize: parsedPayload?.fileSize ?? 0,
            uploadedBy: "producer",
            uploadedByName: adminUser?.name || "Production",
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
              forAdmin: false,
            },
          });

          // RM Phase 1.5: log the upload on the client's contact card if
          // the project has a Contact attached. Failure here must not
          // break the upload flow, so isolate with try/catch.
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
              { route: "POST /api/admin/portal/[id]/assets/upload (activity)" },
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
    logError({ route: "POST /api/admin/portal/[id]/assets/upload" }, err);
    // handleUpload rethrows the authored strings from onBeforeGenerateToken
    // for client mistakes, and raw Blob/parser errors for server faults.
    // Map the known authored strings; everything else gets generic copy so
    // raw provider text never reaches the browser.
    const message = err instanceof Error ? err.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (message === "Stage is required") {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);
