import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export interface VendorSuggestion {
  vendorId: string;
  name: string;
  category: string | null;
  city: string | null;
  preferred: boolean;
  projectCount: number;
  reason: string;
}

export interface ProjectVendorSuggestions {
  items: VendorSuggestion[];
}

export async function projectVendorSuggestions(
  projectId: string,
): Promise<ProjectVendorSuggestions> {
  const { tenantId } = requireTenant();

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId, deletedAt: null },
    select: { id: true },
  });
  if (!project) throw new Error("Project not found");

  const [existingQuotes, existingCommitments, pool, otherQuotes, otherCommitments] = await Promise.all([
    prisma.vendorQuote.findMany({
      where: { projectId },
      select: { vendorId: true },
    }),
    prisma.vendorCommitment.findMany({
      where: { projectId },
      select: { vendorId: true },
    }),
    prisma.vendor.findMany({
      where: { tenantId },
      select: { id: true, name: true, category: true, city: true, preferred: true, origin: true },
    }),
    prisma.vendorQuote.findMany({
      where: {
        tenantId,
        NOT: { projectId: null },
        projectId: { not: projectId },
        project: { deletedAt: null },
      },
      select: { vendorId: true, projectId: true },
    }),
    prisma.vendorCommitment.findMany({
      where: {
        tenantId,
        projectId: { not: projectId },
        project: { deletedAt: null },
      },
      select: { vendorId: true, projectId: true },
    }),
  ]);

  const excludedIds = new Set([
    ...existingQuotes.map((row) => row.vendorId),
    ...existingCommitments.map((row) => row.vendorId),
  ]);
  const candidates = pool.filter((vendor) => !excludedIds.has(vendor.id));
  const poolById = new Map(candidates.map((vendor) => [vendor.id, vendor]));

  const projectIdsByVendor = new Map<string, Set<string>>();
  for (const row of [...otherQuotes, ...otherCommitments]) {
    if (!row.projectId) continue;
    if (!poolById.has(row.vendorId)) continue;
    const set = projectIdsByVendor.get(row.vendorId) ?? new Set<string>();
    set.add(row.projectId);
    projectIdsByVendor.set(row.vendorId, set);
  }

  const byVendorId = new Map<
    string,
    { name: string; category: string | null; city: string | null; preferred: boolean; reason: string }
  >();

  const frequencyOrder = Array.from(projectIdsByVendor.entries())
    .map(([vendorId, set]) => ({ vendorId, count: set.size }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const nameA = poolById.get(a.vendorId)?.name ?? "";
      const nameB = poolById.get(b.vendorId)?.name ?? "";
      return nameA.localeCompare(nameB);
    });

  for (const { vendorId, count } of frequencyOrder) {
    const vendor = poolById.get(vendorId);
    if (!vendor) continue;
    byVendorId.set(vendor.id, {
      name: vendor.name,
      category: vendor.category,
      city: vendor.city,
      preferred: vendor.preferred,
      reason: `Used on ${count} project${count === 1 ? "" : "s"}`,
    });
  }

  for (const vendor of [...candidates].sort((a, b) => a.name.localeCompare(b.name))) {
    if (byVendorId.has(vendor.id) || !vendor.preferred) continue;
    byVendorId.set(vendor.id, {
      name: vendor.name,
      category: vendor.category,
      city: vendor.city,
      preferred: vendor.preferred,
      reason: "Preferred vendor",
    });
  }

  for (const vendor of [...candidates].sort((a, b) => a.name.localeCompare(b.name))) {
    if (byVendorId.size >= 8) break;
    if (byVendorId.has(vendor.id) || vendor.origin !== "TENANT") continue;
    byVendorId.set(vendor.id, {
      name: vendor.name,
      category: vendor.category,
      city: vendor.city,
      preferred: vendor.preferred,
      reason: "In your directory",
    });
  }

  const projectCountById = new Map<string, number>();
  for (const [vendorId, set] of projectIdsByVendor.entries()) {
    projectCountById.set(vendorId, set.size);
  }

  const items: VendorSuggestion[] = Array.from(byVendorId.entries())
    .slice(0, 8)
    .map(([vendorId, entry]) => ({
      vendorId,
      name: entry.name,
      category: entry.category,
      city: entry.city,
      preferred: entry.preferred,
      projectCount: projectCountById.get(vendorId) ?? 0,
      reason: entry.reason,
    }));

  return { items };
}
