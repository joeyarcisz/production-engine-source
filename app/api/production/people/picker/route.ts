import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Phase 5: searchable candidate picker for the BookPerson form.
 *
 * Returns at most 25 bookable candidates from two sources: Persons carrying a
 * bookable projection, and CrewMember rows that have no Person yet. The second
 * source is why a producer can now book anyone the crew directory can find;
 * see lib/people/booking-candidates.ts for the whole argument.
 *
 * Query:
 *   - q: free-text match against name, email, phone (and role, for crew rows)
 *   - role: "crew" | "cast" | "any" (default any)
 *   - scope: "bookable" | "all" (default bookable). scope=all is the
 *     project-metadata search (Director and the like), which needs a real
 *     Person id to link, so it stays Person-only.
 *
 * Each result carries the identity facts the picker UI needs plus the active
 * Standing rate card, so the form can pre-fill the rate the moment a candidate
 * is selected with one round-trip not two.
 *
 * Auth: requireAdminUser. Tenant scoping is explicit on both queries as well
 * as implicit through the Prisma extension.
 */
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import {
  findBookingCandidates,
  PICKER_PAGE_SIZE,
  type PickerRole,
  type PickerScope,
} from "@/lib/people/booking-candidates";

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const url = new URL(request.url);
    const roleRaw = (url.searchParams.get("role") ?? "any").trim().toLowerCase();
    const role: PickerRole = roleRaw === "crew" || roleRaw === "cast" ? roleRaw : "any";
    const scopeRaw = (url.searchParams.get("scope") ?? "bookable").trim().toLowerCase();
    const scope: PickerScope = scopeRaw === "all" ? "all" : "bookable";

    const results = await findBookingCandidates({
      q: url.searchParams.get("q") ?? "",
      role,
      scope,
      tenantId: auth.tenantId,
    });

    return NextResponse.json({
      results,
      hasMore: results.length === PICKER_PAGE_SIZE,
    });
  } catch (error) {
    logError({ route: "GET /api/production/people/picker" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
