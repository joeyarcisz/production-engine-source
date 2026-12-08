import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import {
  API_TOKEN_NAME_MAX,
  ApiTokenLimitError,
  createApiToken,
  listApiTokens,
} from "@/lib/api-tokens";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import { planFeatureMessage, tenantPlanAllows } from "@/lib/billing/plan-features";
import { offeredScopes } from "@/lib/api-v1/registry";

const createSchema = z.object({
  name: z.string().trim().min(1, "Name the token, e.g. Claude on my laptop").max(API_TOKEN_NAME_MAX),
  /** REST API v1 scopes. Only scopes a v1 route uses today can be granted. */
  scopes: z.array(z.string()).max(20).optional(),
  /** ISO instant, in the future; null or absent never expires. */
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ tokens: await listApiTokens() });
}

/** Answers the plaintext token exactly once; only its hash is kept. */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  if (!(await tenantPlanAllows("connector", auth.tenantId))) {
    return NextResponse.json({ error: planFeatureMessage("connector") }, { status: 402 });
  }
  const requested = [...new Set(parsed.data.scopes ?? [])];
  const grantable = apiV1Enabled() ? offeredScopes() : [];
  const refused = requested.filter((scope) => !(grantable as string[]).includes(scope));
  if (refused.length > 0) {
    return NextResponse.json(
      { error: `A token cannot be given ${refused.join(", ")}. ${grantable.length ? `Choose from ${grantable.join(", ")}.` : "The REST API is not open yet."}` },
      { status: 400 },
    );
  }
  const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: "Choose an expiry in the future, or none." }, { status: 400 });
  }
  try {
    const created = await createApiToken({ userId: auth.id, name: parsed.data.name, scopes: requested, expiresAt });
    return NextResponse.json(
      { ...created, tokens: await listApiTokens() },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiTokenLimitError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    throw error;
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
