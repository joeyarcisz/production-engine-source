import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { saturationLastUpdateFor, saturationSourceFor, updateSaturationProject } from "@/lib/saturation/import";
import { saturationRouteError } from "@/lib/saturation/route-error";

/**
 * Update from Saturation, on the project's own Budget tab.
 *
 *   GET   { linked, lastUpdate }  whether this project was imported from
 *         Saturation, and the last update's result so it stays on screen
 *   POST             refresh its actuals and add new Saturation lines
 */

type Context = { params: Promise<{ id: string }> };

async function GET_inner(_request: Request, { params }: Context) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const [source, lastUpdate] = await Promise.all([saturationSourceFor(id), saturationLastUpdateFor(id)]);
  return NextResponse.json({ linked: Boolean(source), lastUpdate: source ? lastUpdate : null });
}

async function POST_inner(_request: Request, { params }: Context) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const source = await saturationSourceFor(id);
  if (!source) {
    return NextResponse.json({ error: "This project was not imported from Saturation." }, { status: 404 });
  }
  try {
    return NextResponse.json(await updateSaturationProject(source));
  } catch (error) {
    return saturationRouteError("POST /api/production/projects/[id]/budget/saturation", error);
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
