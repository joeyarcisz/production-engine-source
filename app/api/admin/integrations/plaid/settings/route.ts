import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { bankMoneyErrorResponse, getBankAlertSettings, saveBankAlertSettings } from "@/lib/plaid-finance-db";

/** The low-balance warning level and the large-deposit alert level, in cents. Null turns one off. */
async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await getBankAlertSettings());
  } catch (error) {
    return bankMoneyErrorResponse(error, "GET plaid settings", "Bank alert settings could not be loaded");
  }
}

const cents = z.number().int().min(0).max(100_000_000_00).nullable();
const schema = z.object({ lowBalanceThresholdCents: cents, largeDepositThresholdCents: cents });

async function PUTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json(await saveBankAlertSettings(parsed.data));
  } catch (error) {
    return bankMoneyErrorResponse(error, "PUT plaid settings", "Bank alert settings could not be saved");
  }
}

export const GET = withTenantRoute(GETInner);
export const PUT = withTenantRoute(PUTInner);
export const runtime = "nodejs";
