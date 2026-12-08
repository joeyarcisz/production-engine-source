import { prisma } from "./prisma";
import { withTenant } from "./tenant-context";
import { PE_BASELINE_TENANT_ID } from "./pe-baseline";
import { baselineEnabledFor } from "./reference-data";
const include = { vendorCategory: true, vendorContacts: { include: { person: true } }, quotes: { include: { lineItems: true, project: { select: { id: true, name: true } } }, orderBy: { updatedAt: "desc" as const } } };
export async function findVisibleVendor(id: string) { const owned = await prisma.vendor.findFirst({ where: { id }, include }); if (owned || !(await baselineEnabledFor("vendors"))) return owned; return withTenant({ tenantId: PE_BASELINE_TENANT_ID }, () => prisma.vendor.findFirst({ where: { id }, include })); }
