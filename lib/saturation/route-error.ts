import { NextResponse } from "next/server";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import { logError } from "@/lib/logger";
import { SaturationError } from "@/lib/saturation/client";
import { SaturationMappingError } from "@/lib/saturation/map";

/** One place that turns a Saturation route failure into honest copy. */
export function saturationRouteError(route: string, error: unknown) {
  if (error instanceof SaturationError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof SaturationMappingError) {
    return NextResponse.json({ error: error.message }, { status: 422 });
  }
  if (error instanceof PlanLimitError) {
    return NextResponse.json({ error: error.message }, { status: error.httpStatus });
  }
  logError({ route }, error);
  return NextResponse.json({ error: "Something went wrong talking to Saturation." }, { status: 500 });
}
