import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { bankMoneyErrorResponse, listMerchantRules, saveMerchantRule } from "@/lib/plaid-finance-db";

/** "Always code <merchant> to <category>": suggestions in the Uncoded bank spend inbox, never posted on their own. */
async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ rules: await listMerchantRules() });
  } catch (error) {
    return bankMoneyErrorResponse(error, "GET plaid rules", "Merchant rules could not be loaded");
  }
}

const schema = z.object({
  merchant: z.string().trim().min(1, "Name the merchant").max(120),
  category: z.string().trim().min(1).max(40).nullable().optional(),
  markPersonal: z.boolean().optional(),
});

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    const rule = await saveMerchantRule({
      merchant: parsed.data.merchant,
      category: parsed.data.category ?? null,
      markPersonal: parsed.data.markPersonal ?? false,
    });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    return bankMoneyErrorResponse(error, "POST plaid rules", "The merchant rule could not be saved");
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
