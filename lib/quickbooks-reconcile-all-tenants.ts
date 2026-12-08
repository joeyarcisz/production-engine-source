import { prisma } from "@/lib/prisma";
import { reconcileExportedClientInvoices } from "@/lib/quickbooks-reconcile";
import { withTenant } from "@/lib/tenant-context";

type TenantReconciler = () => Promise<{ checked: number; alerts: number }>;

export async function reconcileAllActiveTenants(
  reconcile: TenantReconciler = reconcileExportedClientInvoices,
) {
  const tenants = await prisma.tenant.findMany({
    where: { status: "ACTIVE" },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  let checked = 0;
  let alerts = 0;
  for (const tenant of tenants) {
    const result = await withTenant(
      { tenantId: tenant.id, writable: true },
      reconcile,
    );
    checked += result.checked;
    alerts += result.alerts;
  }
  return { checked, alerts };
}
