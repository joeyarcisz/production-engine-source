import { NextResponse } from "next/server";
import { logError } from "@/lib/logger";
import { resolveTimecardSignoffToken } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";
import { applySignoffAction, SignoffActionSchema } from "@/lib/timecard-signoff";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

/**
 * Public: a crew member signs a timecard or flags a problem with it. The
 * token is the access control; PE seam: the tenant is unknown until the token
 * row is read (lib/public-tokens), and every write below runs inside it.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = await rateLimitGuard(RATE_LIMITS.timecardSignoff);
  if (limit.blocked) return limit.response;
  try {
    const { token } = await params;
    const link = await resolveTimecardSignoffToken(token);
    if (!link) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });
    const parsed = SignoffActionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    return await withTenant({ tenantId: link.tenantId }, async () => {
      const closedRefusal = await refuseIfProjectClosed(link.projectId, "sign a timecard");
      if (closedRefusal) return closedRefusal;
      const result = await applySignoffAction(link, parsed.data);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    });
  } catch (error) {
    logError({ route: "POST /api/tc/[token]" }, error);
    return NextResponse.json({ error: "That did not save. Try again." }, { status: 500 });
  }
}
