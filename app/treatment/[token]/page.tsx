import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveTreatmentViewToken } from "@/lib/public-tokens";
import { isTreatmentViewTokenExpired, openTreatmentLinkWhere } from "@/lib/treatment-portal";
import { TreatmentDeck } from "@/components/admin/production/treatment";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { treatmentAssetKeyFromUrl } from "@/lib/treatment-assets";

export const dynamic = "force-dynamic";

// Public viewer for a client-shared treatment. Mirrors the audit-cluster-A
// estimate-share posture in app/estimate/[token]/page.tsx: noindex via the
// metadata.robots block, force-dynamic so token rotations are never cached,
// and 64-char hex format gating before any DB lookup so probes fail fast.
export const metadata = {
  title: "Production Treatment",
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ token: string }>;
}

async function PublicTreatmentPageInner({ treatmentId, token }: { treatmentId: string; token: string }) {
  // PE seam: scoped findFirst over the donor's bare token findUnique; the
  // resolver already matched the token, so re-read by id inside the scope.
  // The read also asks that the job be open (lib/treatment-portal.ts).
  const treatment = await prisma.treatment.findFirst({
    where: openTreatmentLinkWhere(treatmentId, token),
    include: {
      slides: { orderBy: { sortOrder: "asc" } },
    },
  });

  if (!treatment) {
    notFound();
  }

  // PE seam: public-surface branding is TenantConfig data (donor stamped GLM
  // via siteConfig).
  /*
   * getWorkspaceBrand rather than a local three column read of TenantConfig.
   * It returns the same three values this page already used, and it also
   * returns the workspace logo, which the deck has always been built to draw
   * and has never been given. It runs the URL through sanitizeHttpsUrl, which
   * matters here because that value becomes an img src on a public page.
   */
  const brand = await getWorkspaceBrand();
  const companyName = brand.companyName;
  const contactEmail = brand.email;
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "treatment" : null;

  // Expired tokens 404 rather than rendering an explicit "expired" page.
  // Same posture as the estimate route: leaked links die hard with no
  // information leak about whether a token ever existed.
  if (isTreatmentViewTokenExpired(treatment.viewTokenExpiresAt)) {
    notFound();
  }

  // Superseded treatments still resolve, but render a minimal redirect
  // notice instead of the deck. The current link lives on the replacement
  // row, which producers send manually.
  if (treatment.status === "SUPERSEDED") {
    return (
      <main id="main-content" className="min-h-screen bg-black text-white">
        <div className="max-w-xl mx-auto px-6 py-24 sm:py-32">
          <p className="text-[10px] uppercase tracking-[0.3em] text-[#F5A623] font-[family-name:var(--font-heading)] mb-4">
            {companyName.toUpperCase()}
          </p>
          <h1 className="text-2xl sm:text-3xl font-[family-name:var(--font-heading)] mb-6">
            This treatment has been replaced
          </h1>
          <p className="text-sm text-white/80 leading-relaxed">
            A newer version of this treatment is available. Contact your
            producer for the current link.
          </p>
          {contactEmail ? (
            <footer className="mt-16 pt-6 border-t border-white/10">
              <p className="text-[10px] uppercase tracking-widest text-white/50">
                {contactEmail}
              </p>
            </footer>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="min-h-screen bg-black text-white">
      <TreatmentDeck
        treatment={{ id: treatment.id, title: treatment.title, clientName: treatment.clientName, partnershipCredit: treatment.partnershipCredit, directorName: treatment.directorName, directorRole: treatment.directorRole, tagline: treatment.tagline }}
        slides={treatment.slides.map((slide) => {
          const key = treatmentAssetKeyFromUrl(slide.backgroundImageUrl, treatment.tenantId, treatment.projectId);
          return { ...slide, backgroundImageUrl: key ? `/api/treatment/${token}/assets?key=${encodeURIComponent(key)}` : slide.backgroundImageUrl };
        })}
        cornerLogoUrl={brand.logoUrl}
        accentColor={brand.accentColor}
      />
      <div className="fixed bottom-4 right-4 pointer-events-none select-none text-right">
        <p className="text-[9px] uppercase tracking-[0.3em] text-white/40 font-[family-name:var(--font-heading)]">
          {companyName}
        </p>
        {contactEmail ? (
          <p className="text-[9px] tracking-wide text-white/30 mt-0.5">
            {contactEmail}
          </p>
        ) : null}
        {sentWithFrom ? (
          <p className="text-[9px] tracking-wide text-white/30 mt-0.5 pointer-events-auto">
            <a href={`https://production-engine.com/estimator?from=${sentWithFrom}`} rel="noopener" target="_blank">
              Sent with Production Engine
            </a>
          </p>
        ) : null}
      </div>
    </main>
  );
}

// PE seam: this is a session-less public surface, so runPageInTenantScope
// (which scopes off the caller's session) cannot provide the scope. The token
// itself names the tenant: resolve it unscoped via the sanctioned
// lib/public-tokens crossing, then run the donor body inside that tenant.
export default async function PublicTreatmentPage({ params }: PageProps) {
  const { token } = await params;
  const resolved = await resolveTreatmentViewToken(token);
  if (!resolved) notFound();
  return withTenant({ tenantId: resolved.tenantId }, () =>
    PublicTreatmentPageInner({ treatmentId: resolved.treatmentId, token }),
  );
}
