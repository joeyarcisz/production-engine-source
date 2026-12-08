import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { syncContactsFromProvider } from "@/lib/contacts-sync";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await syncContactsFromProvider(auth.tenantId));
  } catch (error) {
    logError({ route: "POST Google Contacts sync" }, error);
    return NextResponse.json(
      {
        error:
          "Google Contacts could not be synced. Reconnect it or try again.",
      },
      { status: 409 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
export const maxDuration = 60;
