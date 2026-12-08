import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CrewProfileForm from "@/components/CrewProfileForm";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand, brandPageMetadata, type WorkspaceBrand } from "@/lib/tenant-branding";

const STATIC_METADATA = { robots: { index: false, follow: false } } as const;

// Public, shareable crew-intake page. Noindex: the link is handed out
// directly to crew, not meant for search. No admin chrome, no admin data.
// PE seam: the page is branded per WORKSPACE (TenantConfig), resolved from
// the slug. The donor's fixed brand is the single-tenant special case.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const brand = await brandForSlug(slug);
  if (!brand) return STATIC_METADATA;
  return {
    ...brandPageMetadata(brand, "Crew Profile"),
    description: `Share your contact details, rates, and gear with ${brand.companyName}.`,
    ...STATIC_METADATA,
  };
}

async function brandForSlug(slug: string): Promise<WorkspaceBrand | null> {
  // Tenant is a ROOT model (pre-tenant read); the branded config read runs
  // inside its scope, same as every other public-token page.
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!tenant) return null;
  return withTenant({ tenantId: tenant.id }, () => getWorkspaceBrand());
}

export default async function CrewProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const brand = await brandForSlug(slug);
  if (!brand) notFound();
  const { companyName: company, logoUrl, accentColor } = brand;
  return (
    <div className="min-h-screen bg-black text-steel font-[family-name:var(--font-body)] flex flex-col">
      <nav className="border-b border-card-border">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-8 w-auto object-contain" />
            ) : null}
            <span className="font-[family-name:var(--font-heading)] font-bold text-sm tracking-[0.18em] uppercase">
              {company}
            </span>
          </div>
          {/* Decorative only: accentColor is a sanitized color TOKEN, never
              used as text or button fill, since there is no contrast check
              against an arbitrary tenant color. */}
          {accentColor ? (
            <span
              aria-hidden="true"
              className="mt-3 block h-[3px] w-12"
              style={{ backgroundColor: accentColor }}
            />
          ) : null}
        </div>
      </nav>

      <main
        id="main-content"
        className="flex-1 w-full max-w-md mx-auto px-6 py-12 sm:py-16"
      >
        <div className="text-xs font-[family-name:var(--font-heading)] uppercase tracking-[0.3em] text-chrome mb-4">
          Crew intake
        </div>
        <h1 className="font-[family-name:var(--font-heading)] font-bold text-3xl uppercase text-white mb-3 leading-tight">
          Crew profile.
        </h1>
        <p className="text-chrome text-sm mb-10 leading-relaxed">
          Send your contact details, rates, and gear so we can keep your
          information current and reach you for the right projects. Fill in
          whatever you have. Just leave at least one way to reach you: email,
          phone, or Instagram.
        </p>
        <CrewProfileForm workspaceSlug={slug} />
      </main>

      <footer className="border-t border-card-border bg-card">
        <div className="max-w-7xl mx-auto px-6 py-6 text-xs text-muted text-center">
          {company}
        </div>
      </footer>
    </div>
  );
}
