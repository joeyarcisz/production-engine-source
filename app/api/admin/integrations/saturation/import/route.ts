import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { importSaturationProject, updateSaturationProject } from "@/lib/saturation/import";
import { saturationRouteError } from "@/lib/saturation/route-error";

const schema = z.object({
  saturationProjectId: z.string().trim().min(1).max(200),
  /** Refresh an already imported project instead of importing it. */
  update: z.boolean().optional(),
});

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  try {
    if (parsed.data.update) {
      return NextResponse.json(await updateSaturationProject(parsed.data.saturationProjectId));
    }
    const result = await importSaturationProject(parsed.data.saturationProjectId);
    return NextResponse.json(result, { status: result.status === "imported" ? 201 : 200 });
  } catch (error) {
    return saturationRouteError("POST /api/admin/integrations/saturation/import", error);
  }
}

export const POST = withTenantRoute(POSTInner);
