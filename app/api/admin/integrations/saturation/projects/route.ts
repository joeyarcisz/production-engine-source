import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { listSaturationProjects } from "@/lib/saturation/import";
import { saturationRouteError } from "@/lib/saturation/route-error";

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ projects: await listSaturationProjects() });
  } catch (error) {
    return saturationRouteError("GET /api/admin/integrations/saturation/projects", error);
  }
}

export const GET = withTenantRoute(GETInner);
