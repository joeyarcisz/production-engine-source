// GLM Admin clone (module 3, wave 4B): donor app/book/[token]/page.tsx.
// Session-less public surface: the token resolves the tenant FROM the row
// (lib/public-tokens resolveProjectBookToken), then the donor body runs
// inside withTenant({ tenantId }) on the scoped client.
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { notFound } from "next/navigation";
import { ProductionBook } from "@/components/production-book/ProductionBook";
import {
  isBookShareOpen,
  loadProjectForBookByShareToken,
} from "@/lib/production-book-loader";
import { isShareExpired } from "@/lib/book-share";
import { resolveProjectBookToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand, brandPageMetadata } from "@/lib/tenant-branding";
import { BrandMark } from "@/components/shared/BrandMark";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveProjectBookToken(token);
  // A closed job's Book 404s, and Next streams this metadata into the 404 too,
  // so it asks the loader's question before naming the workspace.
  const brand = resolved
    ? await withTenant({ tenantId: resolved.tenantId }, async () =>
        (await isBookShareOpen(token)) ? getWorkspaceBrand() : null,
      )
    : null;
  if (!brand) {
    return { title: "Production Book", robots: { index: false, follow: false } };
  }
  return {
    ...brandPageMetadata(brand, "Production Book"),
    robots: { index: false, follow: false },
  };
}

async function PublicBookPageInner({ token }: { token: string }) {
  // Public share links NEVER expose internal crew rates or the production
  // budget. These are hard-coded false and intentionally do not read any
  // query param. Internal preview with rates/budget lives at the
  // session-gated /book-preview/[id] route, not here. Honoring ?rates=1 or
  // ?budget=1 on this public route would let anyone holding a clean share
  // link append the params to read every crew day-rate and the full
  // internal budget.
  const includeRates = false;
  const includeBudget = false;

  const project = await loadProjectForBookByShareToken(token);
  if (!project) notFound();

  // PE seam: public-surface branding is TenantConfig data (donor stamped its
  // own logo marks here).
  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages === false ? null : "book";

  if (isShareExpired(project.shareExpiresAt)) {
    return <ExpiredState companyName={brand.companyName} />;
  }

  return (
    <div className="min-h-screen bg-black">
      <div className="sticky top-0 z-30 bg-black/85 backdrop-blur border-b border-card-border">
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-3 flex items-center gap-3">
          <BrandMark
            companyName={brand.companyName}
            logoUrl={brand.logoUrl}
            accentColor={brand.accentColor}
            size={20}
            rule
          />
          <span className="text-muted">·</span>
          <span className="font-heading uppercase tracking-[0.14em] text-[11px] text-steel truncate">
            Production Book
          </span>
        </div>
      </div>

      <ProductionBook
        project={project}
        includeRates={includeRates}
        includeBudget={includeBudget}
      />
      {sentWithFrom ? (
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 text-center">
          <p className="font-heading uppercase tracking-[0.14em] text-[10px] text-muted">
            <a href={`https://production-engine.com/estimator?from=${sentWithFrom}`} rel="noopener" target="_blank">
              Sent with Production Engine
            </a>
          </p>
        </div>
      ) : null}
    </div>
  );
}

export default async function PublicBookPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveProjectBookToken(token);
  if (!resolved) notFound();
  // No session on a public token page, so nothing stamped a timezone. Resolve
  // the workspace's own zone and carry it into the render scope; every date
  // this page shows a client is otherwise rendered in UTC.
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  return withTenant({ tenantId: resolved.tenantId, timezone: timeZone }, () =>
    PublicBookPageInner({ token }),
  );
}

function ExpiredState({ companyName }: { companyName: string }) {
  return (
    <div className="min-h-screen bg-black text-steel flex items-center justify-center px-6">
      <div className="text-center max-w-md">
        <h1 className="font-heading uppercase tracking-[0.2em] text-xl text-white mb-3">
          Link Expired
        </h1>
        <p className="text-sm text-chrome mb-6">
          This production book link has expired. Please contact the producer
          for a new link.
        </p>
        <div className="font-heading uppercase tracking-[0.2em] text-[10px] text-muted">
          {companyName}
        </div>
      </div>
    </div>
  );
}
