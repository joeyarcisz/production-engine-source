import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Upload a slide background image to Vercel Blob.
 *
 * The builder hits this endpoint with a multipart/form-data POST containing
 * a `file` and an optional `slotKey` so we can scope the blob path. The
 * returned URL is then written to the slide via PUT
 * /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey].
 *
 * Limits: 10MB, jpeg/png/webp only.
 */
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { requireTenant } from "@/lib/tenant-context";
import { reserveStoredBytes, UsageCapError } from "@/lib/billing/usage-caps";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function sanitize(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80);
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const treatment = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
      select: { id: true, version: true },
    });
    if (!treatment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "upload a treatment image");
    if (closedRefusal) return closedRefusal;

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Expected multipart/form-data" },
        { status: 400 },
      );
    }

    const file = formData.get("file");
    const slotKey = formData.get("slotKey");
    if (!(file instanceof File) || file.size <= 0) {
      return NextResponse.json(
        { error: "A file field is required" },
        { status: 400 },
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Image exceeds the 10MB limit" },
        { status: 400 },
      );
    }
    if (file.type && !ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Image must be jpeg, png, or webp" },
        { status: 400 },
      );
    }

    const safeSlot =
      typeof slotKey === "string" && slotKey.trim()
        ? sanitize(slotKey.trim())
        : "slide";
    const safeName = sanitize(file.name || "image");
    const pathname = `treatments/${treatmentId}/${safeSlot}/${Date.now()}-${safeName}`;

    await reserveStoredBytes(requireTenant().tenantId, file.size);
    const blob = await put(pathname, file, {
      access: "public",
      contentType: file.type || undefined,
      addRandomSuffix: false,
    });

    try {
      await logActivity({
        type: "updated",
        description: `Uploaded treatment image (${safeSlot})`,
        projectId: id,
        metadata: { treatmentId, slotKey: safeSlot, url: blob.url },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "POST /api/production/projects/[id]/treatment/[treatmentId]/image logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json({
      url: blob.url,
      pathname: blob.pathname,
      contentType: blob.contentType ?? file.type ?? null,
    });
  } catch (error) {
    if (error instanceof UsageCapError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError(
      { route: "POST /api/production/projects/[id]/treatment/[treatmentId]/image" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
