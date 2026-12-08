// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/files/upload/route.ts behind the
// withTenantRoute seam. The donor's cookie-token read (getSessionUser) is
// replaced by getSessionUserFromRequest (lib/admin-auth), and the
// onUploadCompleted webhook (no session, no AsyncLocalStorage scope) enters
// the tenant scope explicitly via withTenant using the tenantId captured in
// the token payload at upload-start time (w9 upload precedent).
import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { withTenant } from "@/lib/tenant-context";
import {
  authorizeRequest,
  assertProjectTenant,
  assertRelationTenantOrThrow,
  getSessionUserFromRequest,
} from "@/lib/admin-auth";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "@/lib/portal-types";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
      body,
      request,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        const authError = await authorizeRequest();
        if (authError) throw new Error("Unauthorized");

        // PE seam: session resolved from the request cookie (native auth),
        // not the donor's admin-token cookie.
        const adminUser = await getSessionUserFromRequest();

        const parsed = clientPayload ? JSON.parse(clientPayload) : {};
        if (!parsed.category) throw new Error("Category is required");

        if (!adminUser) throw new Error("Unauthorized");

        // Cross-tenant guard: verify the route's projectId belongs to the
        // caller's tenant BEFORE minting a Blob upload token or creating any
        // rows. Without this a tenant-A admin could upload into tenant-B's
        // project by guessing the id. assertProjectTenant returns a 404
        // response when ownership fails; surface it as an upload error.
        const ownershipError = await assertProjectTenant(id, adminUser.tenantId);
        if (ownershipError) throw new Error("Project not found");

        // SEC P0-2 mirror: admin-uploaded project files use the same
        // private blob policy as the portal-uploaded ones so reads
        // always go through the proxy route.
        return {
          allowedContentTypes: ALLOWED_FILE_TYPES,
          maximumSizeInBytes: MAX_FILE_SIZE,
          tokenPayload: JSON.stringify({
            projectId: id,
            tenantId: adminUser.tenantId,
            category: parsed.category,
            notes: parsed.notes || null,
            fileSize: parsed.fileSize || 0,
            uploadedBy: "producer",
            uploadedByName: adminUser.name || "Producer",
          }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        if (!tokenPayload) return;
        const payload = JSON.parse(tokenPayload);

        // onUploadCompleted runs in a webhook callback with no auth or
        // AsyncLocalStorage context. tenantId is captured in the token
        // payload at upload-start time; enter the scope explicitly so the
        // scoped client stamps and verifies the writes (w9 route precedent).
        await withTenant({ tenantId: payload.tenantId }, async () => {
          // Redundant on paper: `payload` is the Blob tokenPayload this route
          // minted at onBeforeGenerateToken time as the route param, AFTER
          // assertProjectTenant passed, and @vercel/blob rejects the callback
          // unless it HMACs under the server-side token. But client.js falls
          // back to the CLIENT's payload when tokenPayload is absent, so if a
          // future edit ever drops it from onBeforeGenerateToken this is the
          // only thing standing between that and a cross-tenant write. One
          // scoped query in a background webhook, and H5 passes honestly
          // instead of being told to look away.
          await assertRelationTenantOrThrow(
            prisma.project,
            payload.projectId,
            "Project",
          );

          await prisma.projectFile.create({
            data: {
              tenantId: payload.tenantId,
              projectId: payload.projectId,
              category: payload.category,
              fileName: blob.pathname.split("/").pop() || blob.pathname,
              fileSize: payload.fileSize,
              fileType: blob.contentType || "application/octet-stream",
              blobUrl: blob.url,
              uploadedBy: payload.uploadedBy,
              uploadedByName: payload.uploadedByName,
              notes: payload.notes,
            },
          });

          await prisma.portalNotification.create({
            data: {
              tenantId: payload.tenantId,
              projectId: payload.projectId,
              type: "file_uploaded",
              message: `${payload.uploadedByName} uploaded ${blob.pathname.split("/").pop() || "a file"}`,
              forAdmin: false,
            },
          });

          try {
            const filename = blob.pathname.split("/").pop() || blob.pathname;
            await logActivity({
              type: "updated",
              description: `Uploaded project file "${filename}"`,
              projectId: payload.projectId,
              metadata: { category: payload.category, filename },
            });
          } catch (activityError) {
            logError({ route: "POST /api/production/projects/[id]/files/upload (activity)" }, activityError);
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
    logError({ route: "POST /api/production/projects/[id]/files/upload" }, err);
    // handleUpload rethrows the authored strings from onBeforeGenerateToken
    // for client mistakes, and raw Blob/parser errors for server faults.
    // Map the known authored strings; everything else gets generic copy so
    // raw provider text never reaches the browser.
    const message = err instanceof Error ? err.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (message === "Project not found") {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    if (message === "Category is required") {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);
