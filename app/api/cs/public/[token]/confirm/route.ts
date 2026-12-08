/**
 * Public, token-gated call-sheet confirmation endpoint.
 *
 * A crew or cast member taps "Confirm" on their personalized call sheet view
 * (/cs/[token]) and this records it on their CallSheetRecipient row. The
 * capability is the high-entropy token in the URL; there is no admin session.
 *
 * It lives under a `public` path segment so proxy.ts allows it without the
 * session gate.
 *
 * Idempotent: confirming twice keeps the original confirmedAt; switching to
 * declined clears it. Confirming also counts as a view.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveCallSheetToken } from "@/lib/public-tokens";
import { logError } from "@/lib/logger";
import { isShareExpired } from "@/lib/share-tokens";

async function POST_inner(
  request: Request,
  recipientId: string,
) {
  try {
    const body = await request.json().catch(() => ({}));
    // Validate explicitly so a typo ("decline", "cancel") cannot silently record
    // a confirm. Absent status defaults to confirmed (the one-tap Confirm path).
    const rawStatus = body?.status;
    if (
      rawStatus !== undefined &&
      rawStatus !== "confirmed" &&
      rawStatus !== "declined"
    ) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    const status: "confirmed" | "declined" =
      rawStatus === "declined" ? "declined" : "confirmed";
    const note =
      typeof body?.note === "string"
        ? body.note.trim().slice(0, 500) || null
        : null;

    // A closed or deleted job's link is shut: 404, and nothing is recorded.
    const recipient = await prisma.callSheetRecipient.findFirst({
      where: { id: recipientId, callSheet: { project: { deletedAt: null } } },
      include: { callSheet: { select: { shareExpiresAt: true } } },
    });

    if (!recipient || recipient.revokedAt) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (isShareExpired(recipient.callSheet.shareExpiresAt)) {
      return NextResponse.json(
        { error: "This call sheet link has expired" },
        { status: 410 },
      );
    }

    const now = new Date();
    const updated = await prisma.callSheetRecipient.update({
      where: { id: recipient.id },
      data: {
        confirmStatus: status,
        // Keep the original confirmedAt on a repeat confirm; clear it on decline.
        confirmedAt: status === "confirmed" ? (recipient.confirmedAt ?? now) : null,
        confirmNote: note,
        // Confirming is also a view.
        firstViewedAt: recipient.firstViewedAt ?? now,
        lastViewedAt: now,
      },
    });

    return NextResponse.json({ ok: true, confirmStatus: updated.confirmStatus });
  } catch (error) {
    logError({ route: "POST /api/cs/public/[token]/confirm" }, error);
    return NextResponse.json({ error: "Failed to confirm" }, { status: 500 });
  }
}

// PE seam: session-less public surface. The token names the tenant: resolve
// it unscoped via the sanctioned lib/public-tokens crossing, then run the
// donor body inside that tenant. Only a per-recipient token can confirm; the
// anonymous whole-sheet shareToken cannot.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const resolved = await resolveCallSheetToken(token);
  if (!resolved || resolved.matched !== "recipient" || !resolved.recipientId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return withTenant({ tenantId: resolved.tenantId }, () =>
    POST_inner(request, resolved.recipientId!),
  );
}
