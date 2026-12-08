import { NextResponse } from "next/server";
import { W9RequestStatus } from "@prisma/client";
import { IntakeBlobStoreUnavailableError } from "@/lib/intake/blob-store";
import { logError } from "@/lib/logger";
import { reserveStoredBytes, UsageCapError } from "@/lib/billing/usage-caps";
import { releaseStoredBytes } from "@/lib/billing/storage-release";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveW9Token } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { parseTaxClassification } from "@/lib/tax-classification";
import {
  finalizeW9Upload,
  isW9RequestExpired,
  resolveW9ContentType,
  sanitizeW9FileName,
  W9_MAX_FILE_SIZE,
  W9UploadConflictError,
} from "@/lib/w9-requests";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const w9Request = await resolveW9Token(token);
  if (!w9Request) {
    return NextResponse.json({ error: "W-9 request not found" }, { status: 404 });
  }
  const status = isW9RequestExpired(w9Request)
    ? W9RequestStatus.EXPIRED
    : w9Request.status;
  return NextResponse.json(
    {
      status,
      uploadedAt: w9Request.uploadedAt?.toISOString() ?? null,
      fileName: w9Request.fileName,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/** Drop a W-9 this request stored but did not keep, and give its storage back. */
async function removeUnclaimedUpload(
  key: string,
  reserved: { tenantId: string; bytes: number } | null,
): Promise<void> {
  try {
    await getTreatmentBlobStore().del(key);
  } catch (deleteError) {
    logError({ route: "POST /api/w9/[token]/upload (blob cleanup)" }, deleteError);
    return;
  }
  if (reserved) await releaseStoredBytes(reserved.tenantId, reserved.bytes);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = await rateLimitGuard(RATE_LIMITS.w9Upload);
  if (limit.blocked) return limit.response;

  // W-9s live in the project's private Blob store (the one treatment images
  // use, reached by storeId and OIDC). There is no BLOB_READ_WRITE_TOKEN on
  // this project, so the old put() refused every upload.
  let uploadedKey: string | null = null;
  // What this request reserved for uploadedKey, given back if it removes the file.
  let reserved: { tenantId: string; bytes: number } | null = null;

  try {
    const { token } = await params;
    // PE seam: public route. The tenant is unknown until the token row is
    // read (lib/public-tokens, the one sanctioned unscoped crossing). All
    // DB work below runs inside the resolved tenant's scope.
    const w9Request = await resolveW9Token(token);

    if (!w9Request) {
      return NextResponse.json({ error: "W-9 request not found" }, { status: 404 });
    }
    if (w9Request.status === W9RequestStatus.CANCELLED) {
      return NextResponse.json({ error: "This W-9 request is no longer active." }, { status: 410 });
    }
    if (w9Request.status === W9RequestStatus.RECEIVED) {
      return NextResponse.json({ error: "This W-9 has already been received." }, { status: 400 });
    }
    if (isW9RequestExpired(w9Request)) {
      await withTenant({ tenantId: w9Request.tenantId }, () =>
        prisma.w9Request.update({
          where: { id: w9Request.id },
          data: { status: W9RequestStatus.EXPIRED },
        })
      );
      return NextResponse.json({ error: "This W-9 request has expired." }, { status: 410 });
    }

    const formData = await request.formData();
    const uploadedByName = String(formData.get("uploadedByName") ?? "").trim();
    const file = formData.get("file");
    const taxClassification = parseTaxClassification(formData.get("taxClassification"));
    if (!uploadedByName || uploadedByName.length < 2) {
      return NextResponse.json({ error: "Add your name before uploading." }, { status: 400 });
    }
    if (!taxClassification) {
      return NextResponse.json(
        { error: "Choose the tax classification you checked on your W-9 (line 3a)." },
        { status: 400 },
      );
    }
    if (!(file instanceof File) || file.size <= 0) {
      return NextResponse.json({ error: "A W-9 file is required." }, { status: 400 });
    }
    if (file.size > W9_MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File exceeds the 4MB upload limit. Take a smaller photo or upload a PDF." }, { status: 400 });
    }
    const fileName = sanitizeW9FileName(file.name || "w9-upload");
    // Public endpoint: the browser-reported type is attacker-controlled and an
    // empty one used to skip the check entirely. The extension has to name a
    // permitted format and a reported type has to agree with it.
    const contentType = resolveW9ContentType(fileName, file.type);
    if (!contentType) {
      return NextResponse.json({ error: "Upload a PDF, JPG, PNG, HEIC, or HEIF file." }, { status: 400 });
    }

    const key = `w9-requests/${w9Request.tenantId}/${w9Request.personId ?? w9Request.vendorId}/${w9Request.id}/${Date.now()}-${fileName}`;
    await reserveStoredBytes(w9Request.tenantId, file.size);
    await getTreatmentBlobStore().put(key, new Uint8Array(await file.arrayBuffer()), { contentType });
    uploadedKey = key;
    reserved = { tenantId: w9Request.tenantId, bytes: file.size };

    // Everything above this line is unserialized: the status check ran against
    // a row read before the blob upload. finalizeW9Upload is the only thing
    // that decides whether this post owns the request.
    const receivedAt = new Date();
    await withTenant({ tenantId: w9Request.tenantId }, () =>
      finalizeW9Upload({
        requestId: w9Request.id,
        token,
        tenantId: w9Request.tenantId,
        personId: w9Request.personId,
        vendorId: w9Request.vendorId,
        receivedAt,
        fileUrl: key,
        fileName,
        fileSize: file.size,
        fileType: contentType,
        uploadedByName,
        uploadedIp: limit.ip,
        uploadedUserAgent: request.headers.get("user-agent")?.slice(0, 500) ?? null,
        taxClassification,
      }),
    );
    uploadedKey = null;

    return NextResponse.json({ ok: true, receivedAt: receivedAt.toISOString() });
  } catch (error) {
    if (error instanceof W9UploadConflictError) {
      // The blob was written before the claim was decided, so drop it rather
      // than leaving an unreferenced W-9 in storage.
      if (uploadedKey) {
        await removeUnclaimedUpload(uploadedKey, reserved);
      }
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    if (uploadedKey) {
      await removeUnclaimedUpload(uploadedKey, reserved);
    }
    if (error instanceof UsageCapError) {
      // Said to the vendor, who cannot change the workspace's plan.
      return NextResponse.json(
        { error: "This workspace has no room for new files right now. Please let them know so they can make space." },
        { status: error.httpStatus },
      );
    }
    if (error instanceof IntakeBlobStoreUnavailableError) {
      logError({ route: "POST /api/w9/[token]/upload (storage unavailable)" }, error);
      return NextResponse.json(
        { error: "File uploads are not configured on this deployment yet." },
        { status: 503 },
      );
    }
    logError({ route: "POST /api/w9/[token]/upload" }, error);
    return NextResponse.json({ error: "W-9 upload failed" }, { status: 500 });
  }
}
