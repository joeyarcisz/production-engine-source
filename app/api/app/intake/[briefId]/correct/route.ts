/**
 * Correct a brief's text (Phase 5 wire acceptance: "corrections leave a stale
 * marker"). The correction updates ONLY the brief body; the existing scope
 * snapshot is left intact and becomes visibly STALE (brief.updatedAt is newer
 * than the snapshot: the scope page renders the stale banner) until the
 * operator regenerates. Nothing is silently re-priced. Session seam,
 * write-gated.
 */
import { withAppTenant, NoSessionError } from "@/lib/app-auth";
import { requireSection } from "@/lib/section-access";
import { TenantNotWritableError } from "@/lib/billing/enforcement";
import { prisma } from "@/lib/prisma";
import { scopeReadHref } from "@/lib/intake/pipeline";
import { logError } from "@/lib/logger";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const CORRECTION_MAX_CHARS = 200_000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ briefId: string }> }
) {
  // This route enters the tenant scope through withAppTenant, not the
  // withTenantRoute wrapper that derives the section from the URL, so it
  // declares the section itself. scripts/check-section-permissions.ts
  // fails the build if a route in a gated tree has neither, and if the
  // section named here disagrees with the one the URL resolves to.
  //
  // `estimates`, same as POST /api/app/intake and the scope-read page that
  // hosts this form: correcting a brief is the first half of re-pricing it.
  const denied = await requireSection("estimates");
  if (denied) return denied;
  try {
    const { briefId } = await params;
    if (!briefId) return Response.json({ error: "Brief id is required" }, { status: 400 });

    const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) return Response.json({ error: "Provide the corrected brief text." }, { status: 400 });
    if (text.length > CORRECTION_MAX_CHARS) {
      return Response.json(
        { error: `Correction is longer than ${CORRECTION_MAX_CHARS.toLocaleString()} characters.` },
        { status: 400 }
      );
    }

    return await withAppTenant(async () => {
      const closedRefusal = await refuseIfBriefProjectClosed(briefId, "correct its brief");
      if (closedRefusal) return closedRefusal;

      const updated = await prisma.brief.updateMany({
        where: { id: briefId },
        data: { rawText: text },
      });
      if (updated.count === 0) {
        return Response.json({ error: "Brief not found in this workspace." }, { status: 404 });
      }
      return Response.json({ briefId, href: scopeReadHref(briefId), stale: true }, { status: 200 });
    }, { write: true });
  } catch (error) {
    if (error instanceof NoSessionError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof TenantNotWritableError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/app/intake/[briefId]/correct" }, error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
