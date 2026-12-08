import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveCallSheetToken } from "@/lib/public-tokens";
import { isShareExpired } from "@/lib/share-tokens";
import { logError } from "@/lib/logger";
import { PrintExpiredState } from "@/components/shared/PrintDocShell";
import { CallSheetConfirmBar } from "@/components/shared/CallSheetConfirmBar";
import {
  CALL_SHEET_PRINT_INCLUDE,
  CallSheetPrintBody,
} from "@/lib/call-sheet-print";
import { formatCallTime } from "@/lib/call-sheet-recipients";
import { getWorkspaceBrand } from "@/lib/tenant-branding";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Call Sheet",
  robots: { index: false, follow: false },
};

async function CallSheetPublicPageInner({
  resolved,
}: {
  resolved: NonNullable<Awaited<ReturnType<typeof resolveCallSheetToken>>>;
}) {
  // PE seam: the "Sent with Production Engine" credit toggle is per-workspace
  // TenantConfig data. Missing config row defaults to shown.
  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "cs" : null;

  // 1. Personalized recipient view. The token resolves to exactly one person on
  //    one call sheet (one tenant). Lead with their call time + a one-tap Confirm
  //    and stamp the view. Falls through to the shared view for legacy links.
  if (resolved.matched === "recipient") {
    // A closed or deleted job's link 404s here, before the view stamp below,
    // so a shut link records no view. Reopening the job serves it again.
    const recipient = await prisma.callSheetRecipient.findFirst({
      where: {
        id: resolved.recipientId!,
        callSheet: { project: { deletedAt: null } },
      },
      include: { callSheet: { include: CALL_SHEET_PRINT_INCLUDE } },
    });
    if (!recipient || recipient.revokedAt) notFound();

    if (isShareExpired(recipient.callSheet.shareExpiresAt)) {
      return <PrintExpiredState label="Call Sheet" brand={brand} />;
    }

    // Best-effort view stamp. A tracking write must NEVER block a crew member
    // from seeing their call sheet: if it throws, log and render anyway.
    try {
      await prisma.callSheetRecipient.update({
        where: { id: recipient.id },
        data: {
          firstViewedAt: recipient.firstViewedAt ?? new Date(),
          lastViewedAt: new Date(),
          viewCount: { increment: 1 },
        },
      });
    } catch (err) {
      logError({ route: "GET /cs/[token] (view-stamp)" }, err);
    }

    const personal = formatCallTime(recipient.personalCall);
    const general = formatCallTime(recipient.callSheet.callTime);

    return (
      <>
        <CallSheetConfirmBar
          token={recipient.token}
          firstName={recipient.name.split(" ")[0] ?? ""}
          personalCall={personal || general}
          generalCall={general}
          isPersonal={Boolean(personal) && personal !== general}
          initialConfirmed={recipient.confirmStatus === "confirmed"}
        />
        <CallSheetPrintBody
          callSheet={recipient.callSheet}
          sentWithFrom={sentWithFrom}
          brand={brand}
        />
      </>
    );
  }

  // 2. Legacy shared link: the whole-sheet token on CallSheet itself. Anonymous,
  //    no personalization, no confirm. Preserves every link sent before this.
  // The same closed-job rule as the personal link above.
  const callSheet = await prisma.callSheet.findFirst({
    where: { id: resolved.sheetId, project: { deletedAt: null } },
    include: CALL_SHEET_PRINT_INCLUDE,
  });

  if (!callSheet) notFound();
  if (isShareExpired(callSheet.shareExpiresAt)) {
    return <PrintExpiredState label="Call Sheet" brand={brand} />;
  }

  return (
    <CallSheetPrintBody
      callSheet={callSheet}
      sentWithFrom={sentWithFrom}
      brand={brand}
    />
  );
}

// PE seam: this is a session-less public surface, so runPageInTenantScope
// (which scopes off the caller's session) cannot provide the scope. The token
// itself names the tenant: resolve it unscoped via the sanctioned
// lib/public-tokens crossing, then run the donor body inside that tenant.
export default async function CallSheetPublicPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveCallSheetToken(token);
  if (!resolved) notFound();
  return withTenant({ tenantId: resolved.tenantId }, () =>
    CallSheetPublicPageInner({ resolved }),
  );
}
