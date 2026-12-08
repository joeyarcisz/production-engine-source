import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export interface LocationSuggestion {
  locationId: string;
  name: string;
  city: string | null;
  state: string | null;
  dayRate: number | null;
  projectCount: number;
  reason: string;
}

export interface ProjectLocationSuggestions {
  items: LocationSuggestion[];
}

function dollars(cents: number | null | undefined): number | null {
  return cents == null ? null : cents / 100;
}

function normalize(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export async function projectLocationSuggestions(
  projectId: string,
): Promise<ProjectLocationSuggestions> {
  const { tenantId } = requireTenant();

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId, deletedAt: null },
    select: { id: true, shootLocation: true },
  });
  if (!project) throw new Error("Project not found");

  const [existing, pool, frequency] = await Promise.all([
    prisma.projectLocation.findMany({
      where: { projectId },
      select: { locationId: true },
    }),
    prisma.location.findMany({
      where: { tenantId, isEnabled: true },
      select: {
        id: true,
        name: true,
        city: true,
        state: true,
        region: true,
        dayRateCents: true,
        origin: true,
        status: true,
      },
    }),
    prisma.projectLocation.groupBy({
      by: ["locationId"],
      where: {
        tenantId,
        projectId: { not: projectId },
        project: { deletedAt: null },
      },
      _count: { _all: true },
      orderBy: { _count: { locationId: "desc" } },
      take: 40,
    }),
  ]);

  const excludedIds = new Set(existing.map((row) => row.locationId));
  const candidates = pool.filter((location) => !excludedIds.has(location.id));
  const poolById = new Map(candidates.map((location) => [location.id, location]));

  const projectCountById = new Map<string, number>();
  for (const row of frequency) {
    projectCountById.set(row.locationId, row._count._all);
  }

  const byLocationId = new Map<
    string,
    { name: string; city: string | null; state: string | null; dayRateCents: number | null; reason: string }
  >();

  for (const row of frequency) {
    const location = poolById.get(row.locationId);
    if (!location) continue;
    const count = row._count._all;
    byLocationId.set(location.id, {
      name: location.name,
      city: location.city,
      state: location.state,
      dayRateCents: location.dayRateCents,
      reason: `Used on ${count} project${count === 1 ? "" : "s"}`,
    });
  }

  const shootLocation = normalize(project.shootLocation);
  if (shootLocation) {
    for (const location of candidates) {
      if (byLocationId.has(location.id)) continue;
      const fields: Array<{ label: string; value: string | null }> = [
        { label: location.city ?? "", value: normalize(location.city) },
        { label: location.state ?? "", value: normalize(location.state) },
        { label: location.region ?? "", value: normalize(location.region) },
      ];
      for (const field of fields) {
        if (!field.value) continue;
        if (shootLocation.includes(field.value) || field.value.includes(shootLocation)) {
          byLocationId.set(location.id, {
            name: location.name,
            city: location.city,
            state: location.state,
            dayRateCents: location.dayRateCents,
            reason: `In ${field.label}`,
          });
          break;
        }
      }
    }
  }

  for (const location of [...candidates].sort((a, b) => a.name.localeCompare(b.name))) {
    if (byLocationId.size >= 8) break;
    if (byLocationId.has(location.id) || location.origin !== "TENANT") continue;
    byLocationId.set(location.id, {
      name: location.name,
      city: location.city,
      state: location.state,
      dayRateCents: location.dayRateCents,
      reason: "In your directory",
    });
  }

  const items: LocationSuggestion[] = Array.from(byLocationId.entries())
    .slice(0, 8)
    .map(([locationId, entry]) => ({
      locationId,
      name: entry.name,
      city: entry.city,
      state: entry.state,
      dayRate: dollars(entry.dayRateCents),
      projectCount: projectCountById.get(locationId) ?? 0,
      reason: entry.reason,
    }));

  return { items };
}
