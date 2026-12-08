import type { TenantBranding } from "@/lib/tenant-branding";
import Link from "next/link";
import { firstOpenAppHref } from "@/lib/app-nav";
import type { MembershipAuthority } from "@/lib/section-permissions";

/**
 * The tenant logo + company name, rendered at the top of both the desktop
 * sidebar and the mobile drawer. Logo is optional: when TenantConfig has no
 * logoUrl, only the name renders. The name is never a hardcoded literal; it
 * comes from getTenantBrandingByTenantId (TenantConfig.companyName, else
 * Tenant.name).
 *
 * The name is also the way back to the top of the app, and it used to be a
 * hardcoded /app/production/projects. That is the same bug the /app entry had:
 * a fixed destination inside a gated section, offered to memberships that do
 * not hold it, from the one row of the shell that is on every screen. It asks
 * lib/app-nav.ts for a door this membership can open, exactly as /app does.
 */
export function AppBrand({
  branding,
  authority,
}: {
  branding: TenantBranding;
  authority: MembershipAuthority;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-card-border px-4 py-4">
      <Link
        href={firstOpenAppHref(authority)}
        className="flex min-w-0 items-center gap-2 rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
        title={branding.companyName}
      >
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={branding.logoUrl}
            alt={`${branding.companyName} logo`}
            className="h-8 w-8 shrink-0 object-contain"
          />
        ) : null}
        <span className="sidebar-label truncate font-[family-name:var(--font-heading)] text-[11px] font-bold uppercase leading-tight tracking-[0.12em] text-white">
          {branding.companyName}
        </span>
      </Link>
    </div>
  );
}
