import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { requireTenant } from "@/lib/tenant-context";
import { approveAuthorization, denyRedirect, OAuthError, validateAuthorizeRequest } from "@/lib/oauth/server";

import { isSameOriginOAuthRequest } from "@/lib/oauth/http";

const bodySchema = z.object({
  query: z.string().max(8000),
  decision: z.enum(["allow", "deny"]),
  expectedTenantId: z.string().min(1).max(200),
  expectedUserId: z.string().min(1).max(200),
});

/**
 * The Allow / Don't allow buttons on /oauth/authorize. The request is checked
 * again here rather than trusted from the page, and the answer is a URL the
 * page navigates to with window.location: the CSP's form-action 'self' would
 * block a form post that redirects to Claude.
 */
async function POSTInner(request: Request) {
  if (!isSameOriginOAuthRequest(request)) return NextResponse.json({ error: "Use the consent page in Production Engine." }, { status: 403 });
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  if (parsed.data.expectedTenantId !== requireTenant().tenantId || parsed.data.expectedUserId !== auth.id) {
    return NextResponse.json({ error: "Your account or workspace changed. Start the connection again." }, { status: 409 });
  }
  const checked = await validateAuthorizeRequest(new URLSearchParams(parsed.data.query));
  if (!checked.ok) return NextResponse.json({ error: checked.message }, { status: 400 });

  let redirect: string;
  try {
    redirect =
      parsed.data.decision === "allow"
        ? await approveAuthorization({ tenantId: requireTenant().tenantId, userId: auth.id, request: checked.request })
        : denyRedirect(checked.request);
  } catch (error) {
    // A refusal (a lapsed plan, a plan without the connector, a lost admin
    // role) carries a sentence for the person on the consent page.
    if (error instanceof OAuthError) return NextResponse.json({ error: error.description }, { status: error.status });
    throw error;
  }
  return NextResponse.json({ redirect }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withTenantRoute(POSTInner);
