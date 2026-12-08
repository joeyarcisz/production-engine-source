import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveTalentCallSheetToken } from "@/lib/public-tokens";
import { isShareExpired } from "@/lib/share-tokens";
import { logError } from "@/lib/logger";
import { PrintExpiredState } from "@/components/shared/PrintDocShell";
import { CallSheetConfirmBar } from "@/components/shared/CallSheetConfirmBar";
import {
  TALENT_CALL_SHEET_PRINT_INCLUDE,
  TalentCallSheetPrintBody,
} from "@/lib/talent-call-sheet-print";
import { formatCallTime } from "@/lib/talent-call-sheet-recipients";
import { getWorkspaceBrand } from "@/lib/tenant-branding";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Talent Call Sheet",
  robots: { index: false, follow: false },
};

async function TalentCallSheetPublicPageInner({
  resolved,
}: {
  resolved: NonNullable<Awaited<ReturnType<typeof resolveTalentCallSheetToken>>>;
}) {
  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "tcs" : null;

  // 1. Personalized recipient view. The token resolves to exactly one talent on
  //    one call sheet. Lead with their call time + a one-tap Confirm and stamp
  //    the view. Falls through to the shared view for legacy links.
  if (resolved.matched === "recipient") {
    // A closed or deleted job's link 404s here, before the view stamp below,
    // so a shut link records no view. Reopening the job serves it again.
    const recipient = await prisma.talentCallSheetRecipient.findFirst({
      where: {
        id: resolved.recipientId!,
        talentCallSheet: { project: { deletedAt: null } },
      },
      include: { talentCallSheet: { include: TALENT_CALL_SHEET_PRINT_INCLUDE } },
    });
    if (!recipient || recipient.revokedAt) notFound();

    if (isShareExpired(recipient.talentCallSheet.shareExpiresAt)) {
      return <PrintExpiredState label="Talent Call Sheet" brand={brand} />;
    }

    // Best-effort view stamp. A tracking write must NEVER block a talent member
    // from seeing their call sheet: if it throws, log and render anyway.
    try {
      await prisma.talentCallSheetRecipient.update({
        where: { id: recipient.id },
        data: {
          firstViewedAt: recipient.firstViewedAt ?? new Date(),
          lastViewedAt: new Date(),
          viewCount: { increment: 1 },
        },
      });
    } catch (err) {
      logError({ route: "GET /tcs/[token] (view-stamp)" }, err);
    }

    const personal = formatCallTime(recipient.personalCall);
    const general = formatCallTime(recipient.talentCallSheet.generalCallTime);

    return (
      <>
        <CallSheetConfirmBar
          token={recipient.token}
          confirmPath={`/api/tcs/public/${recipient.token}/confirm`}
          firstName={recipient.name.split(" ")[0] ?? ""}
          personalCall={personal || general}
          generalCall={general}
          isPersonal={Boolean(personal) && personal !== general}
          initialConfirmed={recipient.confirmStatus === "confirmed"}
        />
        <TalentCallSheetPrintBody
          tcs={recipient.talentCallSheet}
          sentWithFrom={sentWithFrom}
          brand={brand}
        />
      </>
    );
  }

  // 2. Legacy shared link: the whole-sheet token on TalentCallSheet itself.
  //    Anonymous, no personalization, no confirm. Preserves every link sent
  //    before this.
  // The same closed-job rule as the personal link above.
  const tcs = await prisma.talentCallSheet.findFirst({
    where: { id: resolved.sheetId, project: { deletedAt: null } },
    include: TALENT_CALL_SHEET_PRINT_INCLUDE,
  });

  if (!tcs) notFound();
  if (isShareExpired(tcs.shareExpiresAt)) {
    return <PrintExpiredState label="Talent Call Sheet" brand={brand} />;
  }

  return (
    <TalentCallSheetPrintBody
      tcs={tcs}
      sentWithFrom={sentWithFrom}
      brand={brand}
    />
  );
}

// PE seam: this is a session-less public surface, so runPageInTenantScope
// (which scopes off the caller's session) cannot provide the scope. The token
// itself names the tenant: resolve it unscoped via the sanctioned
// lib/public-tokens crossing, then run the donor body inside that tenant.
export default async function TalentCallSheetPublicPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveTalentCallSheetToken(token);
  if (!resolved) notFound();
  return withTenant({ tenantId: resolved.tenantId }, () =>
    TalentCallSheetPublicPageInner({ resolved }),
  );
}
