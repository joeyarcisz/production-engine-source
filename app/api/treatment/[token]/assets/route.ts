import { NextResponse } from "next/server";
import { resolveTreatmentViewToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { isPublicTreatmentAssetAllowed } from "@/lib/treatment-assets";
import { openTreatmentLinkWhere } from "@/lib/treatment-portal";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const missing = () => NextResponse.json({ error: "Image not found." }, { status: 404 });
  try {
    const { token } = await params;
    const resolved = await resolveTreatmentViewToken(token);
    if (!resolved) return missing();
    return await withTenant({ tenantId: resolved.tenantId }, async () => {
      // The page's read, so a closed job's link serves no image either.
      const treatment = await prisma.treatment.findFirst({ where: openTreatmentLinkWhere(resolved.treatmentId, token), include: { slides: true } });
      const key = new URL(request.url).searchParams.get("key") ?? "";
      if (!treatment || !isPublicTreatmentAssetAllowed(treatment, key)) return missing();
      const bytes = await getTreatmentBlobStore().get(key);
      if (!bytes) return missing();
      const type = key.endsWith(".jpg") ? "jpeg" : key.endsWith(".webp") ? "webp" : "png";
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": `image/${type}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    });
  } catch { return missing(); }
}
