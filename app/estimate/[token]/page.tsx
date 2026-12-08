import { notFound } from "next/navigation";
import EstimateClientView from "@/components/admin/EstimateClientView";
import { BrandMark } from "@/components/shared/BrandMark";
import SentWithPE from "@/components/shared/SentWithPE";
import {
  isEstimateExpired,
  isViewTokenExpired,
  toPublicLineItem,
} from "@/lib/estimate-portal";
import { formatEstimateShootWindow } from "@/lib/estimate-shoot-window";
import { prisma } from "@/lib/prisma";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { stripScenarioLabel } from "@/lib/scenario-options";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import EstimatePortalClient from "./EstimatePortalClient";

import { toPublicClientNotes, toPublicEstimateTitle } from "@/lib/estimate-portal";
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ token: string }>;
}

// Public viewer for a client-shared estimate. Match the noindex posture of the
// other share-token pages so an accidental leak or a browser-extension prefetch
// does not publish priced collateral to a search index. resolveEstimatePortalToken
// is a plain lookup with no side effect, so resolving it here too (separately
// from the page body) never double-counts a view.
export async function generateMetadata({ params }: PageProps) {
  const { token } = await params;
  const resolved = token?.length === 64 ? await resolveEstimatePortalToken(token) : null;
  if (!resolved || resolved.matched !== "viewToken") {
    return { title: "Production Estimate", robots: { index: false, follow: false } };
  }
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return {
    ...brandPageMetadata(brand, "Production Estimate"),
    robots: { index: false, follow: false },
  };
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * An INSTANT, resolved through the tenant's wall-clock zone. Use for anything
 * the server stamped at a real moment (clientRespondedAt).
 */
function formatDate(date: Date | null, timeZone: string): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone,
  }).format(new Date(date));
}

/**
 * A DATE-ONLY column, rendered as the calendar day that was typed.
 *
 * `validUntil` is written through normalizeAdminDateInput (midnight UTC), so
 * resolving it in the tenant zone printed the day BEFORE the producer's for
 * every tenant west of UTC. This page told a client an estimate lapsed on the
 * 14th when the producer set the 15th. See lib/estimate-shoot-window.ts for
 * the full rule.
 */
function formatDateOnly(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}

export default async function PublicEstimatePage({ params }: PageProps) {
  const { token } = await params;

  if (!token || token.length !== 64) {
    notFound();
  }

  // PE seam: this is a session-less public surface, so withTenantRoute /
  // runPageInTenantScope (which scope off the caller's session, absent for a
  // client and the WRONG tenant for a signed-in producer opening another
  // workspace's link) cannot provide the scope. The token itself names the
  // tenant: resolve it unscoped through the sanctioned lib/public-tokens
  // crossing, then run the whole page body inside that tenant.
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "viewToken") {
    notFound();
  }

  // A signed-in member of this workspace opening the link (Open Portal) is
  // previewing, not answering: their Approve would accept the estimate and
  // create a project on the client's behalf. Clients have no session here.
  let isProducerPreview = false;
  try {
    const viewerContext = await tenantContextFromSession(await getSession());
    isProducerPreview = viewerContext?.tenantId === resolved.tenantId;
  } catch {
    // No request cookies (or an unreadable session) means a client view.
  }

  const view = await withTenant({ tenantId: resolved.tenantId }, async () => {
    const [estimate, tenantConfig, brand] = await Promise.all([
      prisma.estimate.findFirst({
        where: { id: resolved.estimateId, viewToken: token },
        include: {
          contact: { select: { name: true } },
          client: { select: { name: true, isDefault: true } },
          lineItems: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        },
      }),
      prisma.tenantConfig.findFirst({
        select: {
          ianaTimezone: true,
          showPoweredByOnPublicPages: true,
        },
      }),
      getWorkspaceBrand(),
    ]);
    if (!estimate) return null;
    if (isViewTokenExpired(estimate.viewTokenExpiresAt)) return null;

    const timeZone = tenantConfig?.ianaTimezone || "UTC";

    // PE seam (C2): the database stores integer cents, and `unitRateCents`
    // carries basis points on PERCENT_OF_* lines and cents-per-mile x 100 on
    // PER_MILE lines. Divide by 100 exactly once, here at the read boundary,
    // which lands on the dollars / percent / cents-per-mile shape the shared
    // portal components and lib/estimate-portal expect. Rendering a raw
    // *Cents value here would quote the client 100x their real price.
    const publicItems = estimate.lineItems.map((li) =>
      toPublicLineItem({
        ...li,
        unitRate: li.unitRateCents / 100,
        lineTotal: li.lineTotalCents / 100,
      }),
    );

    return {
      estimateNumber: estimate.estimateNumber ?? "",
      title: toPublicEstimateTitle(estimate.title),
      status: estimate.status,
      shootDays: estimate.shootDays,
      viewMode: estimate.viewMode,
      clientNotes: toPublicClientNotes(estimate.clientNotes),
      totalDollars: estimate.totalCents / 100,
      expired: isEstimateExpired(estimate.validUntil, { timeZone }),
      validUntilStr: formatDateOnly(estimate.validUntil),
      shootWindowStr: formatEstimateShootWindow(
        estimate.shootStartDate,
        estimate.shootEndDate,
      ),
      respondedAtStr: formatDate(estimate.clientRespondedAt, timeZone),
      contactFirstName: estimate.contact?.name?.split(" ")[0] ?? null,
      // The client's own company name reads better on the document than the
      // per-tenant "Unassigned" placeholder client, so fall back to the
      // contact's name when the estimate has no real client on it.
      preparedForName:
        estimate.client && !estimate.client.isDefault
          ? estimate.client.name
          : (estimate.contact?.name ?? null),
      companyName: brand.companyName,
      logoUrl: brand.logoUrl,
      accentColor: brand.accentColor,
      sentWithFrom:
        tenantConfig?.showPoweredByOnPublicPages === false ? null : "estimate",
      publicItems,
    };
  });

  if (!view) {
    notFound();
  }

  // Approve / Request Changes render on every estimate link, in every state,
  // and only close once the client has driven a terminal decision (approved or
  // declined). A shared link is never a dead end with no way to respond.
  const decided = view.status === "ACCEPTED" || view.status === "DECLINED";

  return (
    <main id="main-content" className="min-h-screen bg-black text-white">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        {/* Header */}
        <header className="border-b border-[#F5A623]/30 pb-6 mb-10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <BrandMark
                companyName={view.companyName}
                logoUrl={view.logoUrl}
                accentColor={view.accentColor}
                size={28}
                rule
              />
              <p className="text-[10px] uppercase tracking-widest text-muted mt-3">
                Production Estimate
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-xs text-muted">
                {view.estimateNumber}
              </p>
            </div>
          </div>
        </header>

        {/* Project info */}
        <section className="mb-10">
          <h1 className="text-3xl sm:text-4xl font-[family-name:var(--font-heading)] mb-4">
            {stripScenarioLabel(view.title)}
          </h1>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs uppercase tracking-widest text-muted">
            {view.shootDays ? (
              <span>
                {view.shootDays} Shoot Day{view.shootDays === 1 ? "" : "s"}
              </span>
            ) : null}
            {view.shootWindowStr && <span>{view.shootWindowStr}</span>}
            {view.validUntilStr && <span>Valid Until {view.validUntilStr}</span>}
            {view.preparedForName && <span>Prepared for {view.preparedForName}</span>}
          </div>
        </section>

        {/* Status banners */}
        {view.expired && !decided && (
          <div className="mb-10 bg-amber-500/10 border border-amber-500/30 rounded p-4">
            <p className="text-sm text-amber-400">
              Heads up: this estimate&apos;s valid-until date (
              {view.validUntilStr}) has passed. You can still approve or request
              changes below, and we will confirm current pricing.
            </p>
          </div>
        )}
        {view.status === "ACCEPTED" && (
          <div className="mb-10 bg-green-500/10 border border-green-500/30 rounded p-4">
            <p className="text-sm text-green-400">
              You approved this estimate
              {view.respondedAtStr ? ` on ${view.respondedAtStr}` : ""}. Our team
              is preparing your project and will be in touch with next steps.
            </p>
          </div>
        )}
        {view.status === "REVISION_REQUESTED" && (
          <div className="mb-10 bg-amber-500/10 border border-amber-500/30 rounded p-4">
            <p className="text-sm text-amber-400">
              You requested changes
              {view.respondedAtStr ? ` on ${view.respondedAtStr}` : ""}. We are
              reviewing your notes and will send an updated estimate soon.
            </p>
          </div>
        )}
        {view.status === "DECLINED" && (
          <div className="mb-10 bg-card border border-card-border rounded p-4">
            <p className="text-sm text-muted">This estimate was declined.</p>
          </div>
        )}

        {/* Estimate body */}
        <div className="mb-10">
          <EstimateClientView
            lineItems={view.publicItems}
            mode={view.viewMode}
          />
        </div>

        {/* Grand total */}
        <section className="mb-10 pt-6 border-t-2 border-[#F5A623]/40">
          <div className="flex items-baseline justify-between">
            <span className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Total
            </span>
            <span className="text-3xl text-white font-mono">
              {formatCurrency(view.totalDollars)}
            </span>
          </div>
          {/* CLONE-NOTE (legal copy): the donor prints aiDisclaimers.estimate
              from its lib/legal module. PE has no legal-copy subsystem, so no
              disclaimer text is fabricated here. When that module lands, this
              block and the approve modal are its two consumers. */}
        </section>

        {/* Client notes */}
        {view.clientNotes && (
          <section className="mb-10 bg-card border border-card-border rounded p-5">
            <p className="text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
              Notes
            </p>
            <p className="text-sm text-white whitespace-pre-wrap">
              {view.clientNotes}
            </p>
          </section>
        )}

        {/* Action buttons: present on every live estimate link, regardless of
            status. Only a terminal client decision (handled by the banners
            above) removes them. */}
        {!decided && (
          <EstimatePortalClient
            preview={isProducerPreview}
            token={token}
            contactFirstName={view.contactFirstName}
            estimateNumber={view.estimateNumber}
          />
        )}

        {/* Printable copy. The same document the producer previews internally,
            so what a client prints and what the producer checked cannot drift. */}
        <div className="mt-10 text-center">
          <a
            href={`/estimate/${token}/print`}
            className="inline-block text-[10px] uppercase tracking-widest text-muted underline underline-offset-4 transition-colors hover:text-white"
          >
            Print or save this estimate as a PDF
          </a>
        </div>

        {/* Footer */}
        <footer className="mt-16 pt-6 border-t border-card-border text-center">
          <p className="text-[10px] uppercase tracking-widest text-muted">
            {view.companyName}
          </p>
          <p className="text-[10px] text-muted mt-1">
            Questions? Reply to your email
          </p>
          {view.sentWithFrom ? <SentWithPE from={view.sentWithFrom} /> : null}
        </footer>
      </div>
    </main>
  );
}
