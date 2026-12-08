import { NextResponse } from "next/server";
import { logError } from "@/lib/logger";
import { readWorkspaceLogo } from "@/lib/workspace-logo-store";

/**
 * Serve a workspace logo stored by lib/workspace-logo-store.ts. Public on
 * purpose: logos print on client documents and portal pages that have no
 * workspace session. Only keys matching the logo pattern are readable, so
 * nothing else in the private store is reachable through here.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tenantId: string; file: string }> },
) {
  const { tenantId, file } = await params;
  try {
    const bytes = await readWorkspaceLogo(tenantId, file);
    if (!bytes) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logError({ route: "GET /api/brand-logo/[tenantId]/[file]" }, error);
    return NextResponse.json({ error: "Logo unavailable" }, { status: 503 });
  }
}
