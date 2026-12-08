import { NextResponse } from "next/server";
import { syncContactsFromProvider } from "@/lib/contacts-sync";
import { logError } from "@/lib/logger";
import { syncAllScheduleDaysToCalendar } from "@/lib/schedule-calendar-sync";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

async function POSTInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    if (id === "google_people") {
      return NextResponse.json(await syncContactsFromProvider(auth.tenantId));
    }
    if (id === "google_calendar") {
      return NextResponse.json(
        await syncAllScheduleDaysToCalendar(auth.tenantId),
      );
    }
    return NextResponse.json(
      { error: "This integration does not import records" },
      { status: 400 },
    );
  } catch (error) {
    logError({ route: "POST customer integration sync", provider: id }, error);
    return NextResponse.json(
      { error: `${id === "google_people" ? "Google Contacts" : "Google Calendar"} could not be synced. Reconnect it or try again.` },
      { status: 409 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
export const maxDuration = 60;
