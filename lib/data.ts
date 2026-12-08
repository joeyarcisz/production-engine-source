/**
 * Platform constants (GLM Admin clone seam for the donor's lib/data.ts).
 * Only platform-level values live here; tenant-facing identity (sender
 * addresses, company names, timezones) is TenantConfig DATA. The donor's
 * marketing-site content arrays are NOT ported.
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://production-engine.com";
