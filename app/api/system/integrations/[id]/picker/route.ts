import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import {
  findIntegrationConnection,
  integrationMetadata,
  requireIntegrationAccessToken,
} from "@/lib/integrations/connection";
import { normalizePickedDriveItems } from "@/lib/integrations/google-signin";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

function driveOnly(id: string): NextResponse | null {
  return id === "google_drive"
    ? null
    : NextResponse.json(
        { error: "Only Google Drive has a file picker" },
        { status: 404, headers: NO_STORE },
      );
}

/**
 * The Google Picker runs in the browser and needs the workspace's own Google
 * access token to show the customer their Drive. This hands back only that
 * token, for this workspace's Drive row, to an owner or admin, and never the
 * refresh token. Google access tokens expire within the hour.
 */
async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const wrong = driveOnly(id);
  if (wrong) return wrong;
  try {
    const accessToken = await requireIntegrationAccessToken("google_drive");
    return NextResponse.json({ accessToken }, { headers: NO_STORE });
  } catch (error) {
    // The error message names the service, never the token.
    logError({ route: "GET drive picker token" }, error);
    return NextResponse.json(
      { error: "Google Drive is not connected. Connect Google and try again." },
      { status: 409, headers: NO_STORE },
    );
  }
}

async function savePicked(
  update: (current: ReturnType<typeof normalizePickedDriveItems>) =>
    ReturnType<typeof normalizePickedDriveItems>,
) {
  const row = await findIntegrationConnection("google_drive");
  if (!row || !row.enabled || row.status !== "connected") return null;
  const metadata = integrationMetadata(row.metadata);
  const pickedItems = update(normalizePickedDriveItems(metadata.pickedItems));
  await prisma.tenantIntegration.update({
    where: { id: row.id },
    data: {
      metadata: JSON.parse(
        JSON.stringify({ ...metadata, pickedItems }),
      ) as Prisma.InputJsonValue,
    },
  });
  return pickedItems;
}

/** Add the files and folders the customer just chose in the Picker. */
async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const wrong = driveOnly(id);
  if (wrong) return wrong;
  const body = (await request.json().catch(() => null)) as {
    items?: unknown;
  } | null;
  const added = normalizePickedDriveItems(body?.items);
  if (added.length === 0) {
    return NextResponse.json(
      { error: "No Drive files or folders were chosen" },
      { status: 400 },
    );
  }
  const pickedItems = await savePicked((current) =>
    normalizePickedDriveItems([
      ...added,
      ...current.filter((item) => !added.some((next) => next.id === item.id)),
    ]),
  );
  if (!pickedItems) {
    return NextResponse.json(
      { error: "Google Drive is not connected. Connect Google and try again." },
      { status: 409 },
    );
  }
  return NextResponse.json({ pickedItems });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
