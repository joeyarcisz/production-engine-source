import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { readSearchJson, type SearchCandidate } from "@/lib/search/jev-contract";
import { scoreSearchCandidates } from "@/lib/search/jev-search";

async function POSTInner(request: Request) {
  const user = await requireAdminUser();
  if (user instanceof NextResponse) return user;
  const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    const data = await readSearchJson(request, 160_000) as { query?: unknown; candidates?: unknown };
    if (!data || typeof data.query !== "string" || data.query.length > 300 || !Array.isArray(data.candidates) || data.candidates.length > 200 || data.candidates.some(row => !row || typeof row.id !== "string" || typeof row.title !== "string" || (row.description !== undefined && typeof row.description !== "string"))) return json({ error: "Invalid search" }, 400);
    // This endpoint scores caller-supplied metadata only. It cannot fetch records
    // or expand the caller's tenant, section or project access.
    const scores = await scoreSearchCandidates(data.query, data.candidates as SearchCandidate[], { signal: request.signal });
    return json({ scores });
  } catch { return json({ scores: {} }); }
}

export const POST = withTenantRoute(POSTInner);
