/**
 * Tenant branding loader for the runtime shell (Phase 2).
 *
 * Reads the current tenant's TenantConfig (prisma/schema.prisma TenantConfig:
 * companyName, logoUrl, primaryColor) and returns the three values the shell
 * renders. Falls back gracefully when TenantConfig is absent: the display name
 * degrades to the Tenant.name, and logo/accent degrade to null. There is never
 * a hardcoded tenant name or accent literal: an unbranded tenant simply
 * renders its own name with no logo and no accent bar.
 */
import { prisma } from "@/lib/prisma";

export type TenantBranding = {
  companyName: string;
  logoUrl: string | null;
  accentColor: string | null;
};

export type WorkspaceBrand = {
  companyName: string;
  legalName: string | null;
  logoUrl: string | null;
  accentColor: string | null;
  email: string | null;
  showPoweredByOnPublicPages: boolean;
};

/**
 * Allow only obviously-safe CSS color tokens into the --tenant-accent var so a
 * TenantConfig.primaryColor value can never inject arbitrary CSS. Accepts
 * 3/6/8-digit hex and rgb()/rgba(); anything else degrades to null (no accent).
 */
const SAFE_COLOR =
  /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$|^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$|^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)$/i;

export function sanitizeAccent(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return SAFE_COLOR.test(trimmed) ? trimmed : null;
}

export function sanitizeHttpsUrl(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function sanitizeEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
    ? normalized
    : null;
}

export function sanitizeWorkspaceBrand(input: {
  companyName: string | null | undefined;
  legalName: string | null | undefined;
  logoUrl: string | null | undefined;
  primaryColor: string | null | undefined;
  replyToEmail: string | null | undefined;
  showPoweredByOnPublicPages: boolean | null | undefined;
}): WorkspaceBrand {
  return {
    companyName: input.companyName?.trim() || "Production Engine",
    legalName: input.legalName?.trim() || null,
    logoUrl: sanitizeHttpsUrl(input.logoUrl),
    accentColor: sanitizeAccent(input.primaryColor),
    email: sanitizeEmail(input.replyToEmail),
    showPoweredByOnPublicPages:
      input.showPoweredByOnPublicPages !== false,
  };
}

/** Resolve the tenant-scoped identity used by supported public print paths. */
export async function getWorkspaceBrand(): Promise<WorkspaceBrand> {
  const config = await prisma.tenantConfig.findFirst({
    select: {
      companyName: true,
      legalName: true,
      logoUrl: true,
      primaryColor: true,
      replyToEmail: true,
      showPoweredByOnPublicPages: true,
    },
  });
  return sanitizeWorkspaceBrand({
    companyName: config?.companyName,
    legalName: config?.legalName,
    logoUrl: config?.logoUrl,
    primaryColor: config?.primaryColor,
    replyToEmail: config?.replyToEmail,
    showPoweredByOnPublicPages: config?.showPoweredByOnPublicPages,
  });
}

/**
 * What the runtime shell needs to frame a page, by tenant id, the only
 * resolver. Returns null when there is no such tenant, so the caller can fall
 * through to its own provisioning state rather than framing an empty shell.
 *
 * `timeZone` is returned BESIDE `branding`, not inside it, on purpose.
 * TenantBranding is handed to AppShell, which is a client component, so every
 * field on it is serialised into the page. The zone is server-side input for
 * date arithmetic (app/app/layout.tsx counts the days left in a free trial
 * with it) and has no business in the browser bundle.
 *
 * Neither value costs a query of its own: this read already used
 * `include: { config: true }`, so the whole TenantConfig row, ianaTimezone
 * included, was being loaded and then dropped.
 */
/**
 * Workspace facts the shell hands to product analytics. Plain strings, no
 * config or billing detail, because they are serialised into every event.
 */
export type TenantShellIdentity = {
  slug: string;
  name: string;
  planTier: string;
  status: string;
};

export async function getTenantShell(
  tenantId: string
): Promise<
  { branding: TenantBranding; timeZone: string; identity: TenantShellIdentity } | null
> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { config: true },
  });
  if (!tenant) return null;
  const config = tenant.config;
  return {
    branding: {
      companyName: config?.companyName?.trim() || tenant.name,
      logoUrl: sanitizeHttpsUrl(config?.logoUrl),
      accentColor: sanitizeAccent(config?.primaryColor),
    },
    // The column is non-null with a "UTC" default, so this only falls back for
    // a tenant that has no TenantConfig row at all.
    timeZone: config?.ianaTimezone || "UTC",
    identity: {
      slug: tenant.slug,
      name: tenant.name,
      planTier: tenant.planTier,
      status: tenant.status,
    },
  };
}

/**
 * Tab title, favicon and link-preview image for a tenant's public page, so a
 * shared call sheet or invoice unfurls as the workspace, not as Production
 * Engine. Pass a WorkspaceBrand already resolved for the page's tenant.
 */
export function brandPageMetadata(
  brand: Pick<WorkspaceBrand, "companyName" | "logoUrl">,
  pageTitle: string,
): {
  title: string;
  icons?: { icon: string; apple: string };
  openGraph: { title: string; siteName: string; images?: string[] };
} {
  const title = `${pageTitle} · ${brand.companyName}`;
  return {
    title,
    ...(brand.logoUrl ? { icons: { icon: brand.logoUrl, apple: brand.logoUrl } } : {}),
    openGraph: {
      title,
      siteName: brand.companyName,
      ...(brand.logoUrl ? { images: [brand.logoUrl] } : {}),
    },
  };
}
