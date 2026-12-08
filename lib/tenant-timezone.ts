/**
 * The workspace's wall-clock zone, read from TenantConfig.
 *
 * PE seam (C8): the zone is TENANT DATA, never a code literal, the donor's
 * home timezone is banned outright by scripts/check-de-glm.mjs. Server code
 * inside a tenant scope normally gets it for free, because lib/admin-auth
 * stamps `timezone` into the AsyncLocalStorage context and lib/dates resolves
 * from there.
 *
 * Two situations need this helper instead:
 *
 *  1. Public token pages (/cs, /tcs, /sds, /d) have no session, so nothing
 *     stamped a zone. They print the documents crew and clients actually read,
 *     which is exactly where a wrong day does the most damage.
 *  2. A nested async Server Component re-enters the tenant scope with
 *     `withTenant({ tenantId })` because the parent page's scope has already
 *     unwound by the time React renders it. That re-entry builds a FRESH
 *     context, so any timezone the auth seam stamped is gone unless it is put
 *     back. Re-entering with the value this returns restores it.
 */
import { prisma } from "@/lib/prisma";
import { getTenant } from "@/lib/tenant-context";

export const FALLBACK_TIME_ZONE = "UTC";

export async function getTenantTimeZone(): Promise<string> {
  const stamped = getTenant()?.timezone;
  if (stamped) return stamped;
  const config = await prisma.tenantConfig.findFirst({
    select: { ianaTimezone: true },
  });
  return config?.ianaTimezone || FALLBACK_TIME_ZONE;
}
