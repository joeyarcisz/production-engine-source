import { NextResponse } from "next/server";
import { NoSessionError, withAppTenant } from "@/lib/app-auth";
import { reopenOnFree } from "@/lib/billing/free-idle";
import { logError } from "@/lib/logger";

/**
 * Owner-only: reopen a workspace released from Free for being idle
 * (lib/billing/free-idle.ts). Not write-gated, because the workspace is
 * read-only until this succeeds.
 */
export async function POST(): Promise<Response> {
  try {
    return await withAppTenant(
      async (ctx) => {
        const outcome = await reopenOnFree(ctx.tenantId);
        if (outcome === "free") return NextResponse.json({ status: "FREE" });
        if (outcome === "locked") {
          return NextResponse.json(
            {
              error:
                "Every Free spot is taken right now, so the workspace stays read-only. Choose a plan to keep working. Nothing has been deleted.",
            },
            { status: 409 },
          );
        }
        return NextResponse.json(
          { error: "This workspace is not waiting to reopen on Free." },
          { status: 409 },
        );
      },
      { role: "OWNER" },
    );
  } catch (error) {
    if (error instanceof NoSessionError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof Error && "httpStatus" in error) {
      return NextResponse.json(
        { error: error.message },
        { status: Number((error as { httpStatus: number }).httpStatus) },
      );
    }
    logError({ route: "POST /api/stripe/free-reopen" }, error);
    return NextResponse.json({ error: "The workspace could not be reopened." }, { status: 500 });
  }
}
