import { NextResponse } from "next/server";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";
import { IntakeBlobStoreUnavailableError } from "@/lib/intake/blob-store";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { isTreatmentAssetKey, readTreatmentBody, storeTreatmentImage, TREATMENT_IMAGE_MAX_BYTES } from "@/lib/treatment-assets";
import { TreatmentAgentError } from "@/lib/treatment-agent-contract";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { UsageCapError } from "@/lib/billing/usage-caps";

function failure(error: unknown) {
  if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof UsageCapError) return NextResponse.json({ error: error.message }, { status: error.httpStatus });
  if (error instanceof IntakeBlobStoreUnavailableError) return NextResponse.json({ error: "Private image storage is unavailable. Your file has not been saved." }, { status: 503 });
  return NextResponse.json({ error: "The reference image could not be saved or opened. Try again." }, { status: 500 });
}

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const { tenantId } = requireTenant();
    if (!await prisma.project.findFirst({ where: { id }, select: { id: true } })) throw new TreatmentAgentError("Project not found.", 404);
    const closedRefusal = await refuseIfProjectClosed(id, "upload a treatment reference");
    if (closedRefusal) return closedRefusal;
    const bytes = await readTreatmentBody(request, TREATMENT_IMAGE_MAX_BYTES + 64 * 1024);
    let data: FormData;
    try { data = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData(); }
    catch { throw new TreatmentAgentError("Choose an image file to upload."); }
    const file = data.get("file");
    if (!(file instanceof File)) throw new TreatmentAgentError("Choose an image file to upload.");
    const image = await storeTreatmentImage({ tenantId, projectId: id, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    return NextResponse.json({ image }, { status: 201 });
  } catch (error) { return failure(error); }
}

async function GET_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  try {
    const { id } = await params;
    const { tenantId } = requireTenant();
    if (!await prisma.project.findFirst({ where: { id }, select: { id: true } })) throw new TreatmentAgentError("Project not found.", 404);
    const key = new URL(request.url).searchParams.get("key") ?? "";
    if (!isTreatmentAssetKey(key, tenantId, id)) throw new TreatmentAgentError("Image not found.", 404);
    const bytes = await getTreatmentBlobStore().get(key);
    if (!bytes) throw new TreatmentAgentError("Image not found.", 404);
    const type = key.endsWith(".jpg") ? "jpeg" : key.endsWith(".webp") ? "webp" : "png";
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": `image/${type}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return failure(error); }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
