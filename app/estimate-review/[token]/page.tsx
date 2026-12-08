import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EstimateClientView from "@/components/admin/EstimateClientView";
import { BrandMark } from "@/components/shared/BrandMark";
import { toPublicLineItem } from "@/lib/estimate-portal";
import { formatEstimateShootWindow } from "@/lib/estimate-shoot-window";
import { estimateStatusLabel } from "@/lib/estimate-status";
import { prisma } from "@/lib/prisma";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { isShareExpired } from "@/lib/share-tokens";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ token: string }>;
}

// The team-review link from "Share with Team". Same noindex posture as the
// client portal: it carries the producer's full pricing math.
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "shareToken") {
    return { title: "Estimate Review", robots: { index: false, follow: false } };
  }
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return {
    ...brandPageMetadata(brand, "Estimate Review"),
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

/** Date-only columns print as the typed calendar day (see estimate/[token]). */
function formatDateOnly(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}

/**
 * Read-only on purpose. The donor put Approve / Request Changes on this link
 * too, but a teammate reviewing numbers must not be able to accept the
 * estimate (which creates a project) on the client's behalf.
 */
export default async function EstimateReviewPage({ params }: PageProps) {
  const { token } = await params;

  // PE seam: session-less public surface, so the token names the tenant.
  // Only a share token opens this page; a client view token does not.
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "shareToken") {
    notFound();
  }

  const view = await withTenant({ tenantId: resolved.tenantId }, async () => {
    const [estimate, brand] = await Promise.all([
      prisma.estimate.findFirst({
        where: { id: resolved.estimateId, shareToken: token },
        include: {
          contact: { select: { name: true } },
          client: { select: { name: true, isDefault: true } },
          lineItems: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        },
      }),
      getWorkspaceBrand(),
    ]);
    if (!estimate) return null;
    const companyName = brand.companyName;
    if (isShareExpired(estimate.shareExpiresAt)) {
      return { expired: true as const, companyName, logoUrl: brand.logoUrl, accentColor: brand.accentColor };
    }
    return {
      expired: false as const,
      companyName,
      logoUrl: brand.logoUrl,
      accentColor: brand.accentColor,
      estimateNumber: estimate.estimateNumber ?? "",
      title: estimate.title,
      status: estimate.status,
      shootDays: estimate.shootDays,
      validUntilStr: formatDateOnly(estimate.validUntil),
      shootWindowStr: formatEstimateShootWindow(
        estimate.shootStartDate,
        estimate.shootEndDate,
      ),
      linkExpiresStr: formatDateOnly(estimate.shareExpiresAt),
      preparedForName:
        estimate.client && !estimate.client.isDefault
          ? estimate.client.name
          : (estimate.contact?.name ?? null),
      notes: estimate.notes,
      clientNotes: estimate.clientNotes,
      totalDollars: estimate.totalCents / 100,
      // PE seam (C2): cents in the database, dollars in the view, divided once.
      items: estimate.lineItems.map((li) =>
        toPublicLineItem({
          ...li,
          unitRate: li.unitRateCents / 100,
          lineTotal: li.lineTotalCents / 100,
        }),
      ),
    };
  });

  if (!view) {
    notFound();
  }

  if (view.expired) {
    return (
      <main
        id="main-content"
        className="min-h-screen bg-black text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md text-center space-y-3">
          <p className="font-[family-name:var(--font-heading)] uppercase tracking-[0.3em] text-xs text-[#F5A623]">
            Review link expired
          </p>
          <p className="text-sm text-muted">
            This link is no longer active. Ask {view.companyName} for a fresh one.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="min-h-screen bg-black text-white">
      <div className="bg-[#F5A623]/15 border-b border-[#F5A623]/40">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-[family-name:var(--font-heading)] uppercase tracking-[0.3em] text-[10px] text-[#F5A623]">
              Internal review, not for the client
            </p>
            <p className="text-xs text-chrome mt-0.5">
              A {view.companyName} team copy with the full pricing math. Status:{" "}
              {estimateStatusLabel(view.status)}.
            </p>
          </div>
          {view.linkExpiresStr && (
            <p className="text-[11px] uppercase tracking-widest text-muted">
              Link expires {view.linkExpiresStr}
            </p>
          )}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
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
            <p className="font-mono text-xs text-muted">{view.estimateNumber}</p>
          </div>
        </header>

        <section className="mb-10">
          <h1 className="text-3xl sm:text-4xl font-[family-name:var(--font-heading)] mb-4">
            {view.title}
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

        <div className="mb-10">
          <EstimateClientView lineItems={view.items} mode="DETAILED" internal />
        </div>

        <section className="mb-10 pt-6 border-t-2 border-[#F5A623]/40">
          <div className="flex items-baseline justify-between">
            <span className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Total
            </span>
            <span className="text-3xl text-white font-mono">
              {formatCurrency(view.totalDollars)}
            </span>
          </div>
        </section>

        {view.clientNotes && (
          <section className="mb-10 bg-card border border-card-border rounded p-5">
            <p className="text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
              Client-facing notes
            </p>
            <p className="text-sm text-white whitespace-pre-wrap">{view.clientNotes}</p>
          </section>
        )}

        {view.notes && (
          <section className="mb-10 bg-card border border-card-border rounded p-5">
            <p className="text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
              Internal notes
            </p>
            <p className="text-sm text-white whitespace-pre-wrap">{view.notes}</p>
          </section>
        )}

        <footer className="mt-16 pt-6 border-t border-card-border text-center">
          <p className="text-[10px] uppercase tracking-widest text-muted">
            {view.companyName}
          </p>
          <p className="text-[10px] text-muted mt-1">
            Internal review copy. Do not forward to clients.
          </p>
        </footer>
      </div>
    </main>
  );
}
