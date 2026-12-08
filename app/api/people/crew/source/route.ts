import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { sourceCrew, type SourceCrewParams } from "@/lib/crew-sourcing";

// Read-only crew sourcing. Ranks the crew directory for a producer's query
// using existing signals (collaboration history, availability, rate, rating,
// tier, recency). No writes, no schema dependency beyond fields already in
// production. Admin-only, same gate as GET /api/people/crew.

function str(v: string | null): string | undefined {
  if (v == null) return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function num(v: string | null): number | undefined {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function date(v: string | null): Date | undefined {
  if (v == null || v.trim() === "") return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);

    const tierRaw = str(searchParams.get("minTier"))?.toUpperCase();
    const minTier =
      tierRaw === "A" || tierRaw === "B" || tierRaw === "C" || tierRaw === "D"
        ? tierRaw
        : undefined;

    const params: SourceCrewParams = {
      role: str(searchParams.get("role")),
      department: str(searchParams.get("department")),
      metro: str(searchParams.get("metro")),
      keyword: str(searchParams.get("keyword")),
      minRating: num(searchParams.get("minRating")),
      // PE seam (C2): the form field is dollars; cents at the boundary.
      maxDayRate: (() => {
        const dollars = num(searchParams.get("maxDayRate"));
        return dollars == null ? undefined : Math.round(dollars * 100);
      })(),
      minTier,
      workedWithPersonId: str(searchParams.get("workedWithPersonId")),
      availableFrom: date(searchParams.get("availableFrom")),
      availableTo: date(searchParams.get("availableTo")),
      limit: num(searchParams.get("limit")),
    };

    // An availability window needs both ends; drop a half-specified one so it
    // is treated as "no window" rather than silently mis-filtering.
    if (!params.availableFrom || !params.availableTo) {
      params.availableFrom = undefined;
      params.availableTo = undefined;
    }

    const results = await sourceCrew(params);
    return NextResponse.json({ results, count: results.length });
  } catch (error) {
    logError({ route: "GET /api/people/crew/source" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
