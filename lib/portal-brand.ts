import { getClientSession } from "@/lib/client-auth";
import { getCurrentTenantId, withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand, type WorkspaceBrand } from "@/lib/tenant-branding";

/**
 * Resolve the signed-in client's workspace brand for a portal server page.
 *
 * getClientSession (lib/client-auth.ts) validates the cookie and enters the
 * session's tenant scope, so the brand read runs on the scoped client. Returns
 * null when there is no session yet (login, access, setup, or an expired
 * cookie): those surfaces keep a neutral identity instead of guessing a tenant.
 */
export async function resolvePortalBrand(): Promise<WorkspaceBrand | null> {
  const session = await getClientSession();
  const tenantId = session ? getCurrentTenantId() : null;
  if (!tenantId) return null;
  return withTenant({ tenantId, role: "CLIENT" }, () => getWorkspaceBrand());
}
