import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";

const VALID_SLUG = /^[a-z0-9][a-z0-9_-]*$/i;

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { slug } = await params;
  if (!VALID_SLUG.test(slug)) {
    return NextResponse.json({ error: "Invalid slug" }, { status: 400 });
  }

  // CLONE-NOTE: interactive social-image rendering requires the external
  // Chromium pack. Keep the donor URL stable and surface the provider gate.
  return NextResponse.json(
    { error: "Interactive image rendering is not configured" },
    { status: 503 },
  );
}

export const GET = withTenantRoute(GETInner);
