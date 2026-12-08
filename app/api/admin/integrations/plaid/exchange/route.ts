import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { connectPlaidItem, plaidErrorResponse } from "@/lib/plaid";

const schema = z.object({ publicToken: z.string().trim().min(1, "Missing the Plaid public token").max(500) });

/** Finishes Plaid Link: stores the bank connection and runs its first sync. */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  try {
    const result = await connectPlaidItem(auth.tenantId, parsed.data.publicToken);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return plaidErrorResponse(error, "POST /api/admin/integrations/plaid/exchange", "The bank could not be connected");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
