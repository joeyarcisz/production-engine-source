import { NextResponse } from "next/server";
import {
  getOAuthIntegrationProvider,
  isCustomerIntegrationId,
} from "@/lib/integrations/catalog";
import { disconnectIntegration } from "@/lib/integrations/connection";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  if (!isCustomerIntegrationId(id)) {
    return NextResponse.json(
      { error: "Integration not found" },
      { status: 404 },
    );
  }
  if (id === "quickbooks") {
    return NextResponse.json(
      { error: "Use the QuickBooks disconnect action" },
      { status: 400 },
    );
  }
  const provider = getOAuthIntegrationProvider(id);
  if (!provider) {
    return NextResponse.json(
      { error: "Integration not found" },
      { status: 404 },
    );
  }
  const removed = await disconnectIntegration(provider.id);
  if (!removed) {
    return NextResponse.json(
      { error: `${provider.name} is not connected` },
      { status: 404 },
    );
  }
  return NextResponse.json({ success: true });
}

export const DELETE = withTenantRoute(DELETEInner);
