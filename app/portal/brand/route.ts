import { NextResponse } from "next/server";
import { resolvePortalBrand } from "@/lib/portal-brand";

/**
 * The signed-in client's workspace brand, for the portal's client components
 * (PortalHomePage, PortalProjectClient) to paint their top bar with. Kept
 * separate from /api/portal/me so that route's shape and its own tests stay
 * untouched: this is the only new surface the portal branding work needed.
 *
 * No session cookie, or a cookie that does not resolve, returns brand: null;
 * the caller falls back to a neutral identity rather than guessing a tenant.
 */
export async function GET() {
  const brand = await resolvePortalBrand();
  return NextResponse.json({ brand });
}
