import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { rankGearForNeed, type GearItem as RankableGearItem, type GearNeed } from "@/lib/project-gear-intelligence";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";

export interface GearSuggestion {
  gearItemId: string;
  name: string;
  category: string | null;
  dailyRate: number | null;
  reason: string;
  projectCount: number;
}

export interface ProjectEquipmentSuggestions {
  items: GearSuggestion[];
}

export const GEAR_NEEDS_BY_PROJECT_TYPE: Record<string, readonly GearNeed[]> = {
  commercial: [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "c70", "komodo"] },
    { label: "Lenses", terms: ["lens", "zeiss", "cooke", "primes"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel", "m40"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Monitor", terms: ["monitor", "field monitor"] },
  ],
  "brand-film": [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "komodo"] },
    { label: "Lenses", terms: ["lens", "zeiss", "cooke", "primes"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Gimbal", terms: ["gimbal", "ronin", "stabilizer"] },
    { label: "Drone", terms: ["drone", "mavic", "inspire"] },
  ],
  "social-media": [
    { label: "Camera body", terms: ["camera", "fx6", "fx3", "c70"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "aputure", "led panel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
  corporate: [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "c70"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
    { label: "Monitor", terms: ["monitor", "field monitor"] },
  ],
  documentary: [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "fx3"] },
    { label: "Lenses", terms: ["lens", "zoom lens", "primes"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Tripod", terms: ["tripod", "sticks", "monopod"] },
  ],
  event: [
    { label: "Camera body", terms: ["camera", "fx6", "fx3", "c70"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "led panel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
  "product-demo": [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "komodo"] },
    { label: "Lenses", terms: ["lens", "macro", "zeiss", "cooke"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
  "music-video": [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "komodo"] },
    { label: "Lenses", terms: ["lens", "zeiss", "cooke", "primes"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Gimbal", terms: ["gimbal", "ronin", "stabilizer"] },
    { label: "Drone", terms: ["drone", "mavic", "inspire"] },
  ],
  testimonial: [
    { label: "Camera body", terms: ["camera", "fx6", "c70", "fx3"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
  training: [
    { label: "Camera body", terms: ["camera", "fx6", "c70", "fx3"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "led panel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
  narrative: [
    { label: "Camera body", terms: ["camera", "alexa", "komodo", "fx6"] },
    { label: "Lenses", terms: ["lens", "zeiss", "cooke", "primes"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel", "m40"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Gimbal", terms: ["gimbal", "ronin", "stabilizer"] },
    { label: "Monitor", terms: ["monitor", "field monitor"] },
  ],
  other: [
    { label: "Camera body", terms: ["camera", "alexa", "fx6", "c70"] },
    { label: "Wireless audio", terms: ["wireless", "lav", "audio", "sennheiser"] },
    { label: "Key light", terms: ["light", "aputure", "skypanel"] },
    { label: "Tripod", terms: ["tripod", "sticks"] },
  ],
};

function dollars(cents: number | null | undefined): number | null {
  return cents == null ? null : cents / 100;
}

export async function projectEquipmentSuggestions(
  projectId: string,
): Promise<ProjectEquipmentSuggestions> {
  const { tenantId } = requireTenant();

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId, deletedAt: null },
    select: { id: true, projectType: true },
  });
  if (!project) throw new Error("Project not found");

  const [existing, gearItems, cinematographySuggestions] = await Promise.all([
    prisma.projectEquipment.findMany({
      where: { projectId },
      select: { gearItemId: true, name: true },
    }),
    prisma.gearItem.findMany({
      where: { tenantId, active: true, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
      select: { id: true, name: true, category: true, dailyRateCents: true, active: true },
    }),
    prisma.cinematographyGearSuggestion.findMany({
      where: { status: "suggested", plan: { projectId } },
      select: { name: true },
    }),
  ]);

  const excludedIds = new Set(existing.map((row) => row.gearItemId).filter((id): id is string => !!id));
  const excludedNames = new Set(existing.map((row) => row.name.toLowerCase()));
  const inventory: RankableGearItem[] = gearItems.filter(
    (item) => !excludedIds.has(item.id) && !excludedNames.has(item.name.toLowerCase()),
  );

  const cinematographyNeeds: GearNeed[] = cinematographySuggestions.map((row) => ({
    label: row.name,
    terms: row.name.toLowerCase().split(/\W+/).filter((w) => w.length > 2),
  }));
  const typeNeeds = GEAR_NEEDS_BY_PROJECT_TYPE[project.projectType ?? "other"] ?? GEAR_NEEDS_BY_PROJECT_TYPE.other;
  const needs = [...cinematographyNeeds, ...typeNeeds];

  const byGearItemId = new Map<string, { name: string; category: string | null; dailyRateCents: number | null; reason: string }>();
  for (const need of needs) {
    const ranked = rankGearForNeed(inventory, need).slice(0, 2);
    for (const item of ranked) {
      if (byGearItemId.has(item.id)) continue;
      byGearItemId.set(item.id, {
        name: item.name,
        category: item.category ?? null,
        dailyRateCents: item.dailyRateCents ?? null,
        reason: `Fits ${need.label}`,
      });
    }
  }

  const frequency = await prisma.projectEquipment.groupBy({
    by: ["gearItemId"],
    where: {
      tenantId,
      gearItemId: { not: null },
      projectId: { not: projectId },
      project: { deletedAt: null },
    },
    _count: { _all: true },
    orderBy: { _count: { gearItemId: "desc" } },
    take: 40,
  });

  const projectCountById = new Map<string, number>();
  for (const row of frequency) {
    if (row.gearItemId) projectCountById.set(row.gearItemId, row._count._all);
  }

  const inventoryById = new Map(inventory.map((item) => [item.id, item]));
  for (const row of frequency) {
    const gearItemId = row.gearItemId;
    if (!gearItemId || byGearItemId.has(gearItemId)) continue;
    const item = inventoryById.get(gearItemId);
    if (!item) continue;
    const count = row._count._all;
    byGearItemId.set(gearItemId, {
      name: item.name,
      category: item.category ?? null,
      dailyRateCents: item.dailyRateCents ?? null,
      reason: `Used on ${count} project${count === 1 ? "" : "s"}`,
    });
  }

  // A small inventory still deserves a full row: whatever owned gear is left
  // after fit and frequency is listed as plain in-house, so the producer sees
  // the shelf, not only the algorithm's picks.
  for (const item of [...inventory].sort((a, b) => a.name.localeCompare(b.name))) {
    if (byGearItemId.size >= 8) break;
    if (byGearItemId.has(item.id) || excludedIds.has(item.id) || excludedNames.has(item.name.toLowerCase())) continue;
    byGearItemId.set(item.id, {
      name: item.name,
      category: item.category ?? null,
      dailyRateCents: item.dailyRateCents ?? null,
      reason: "In-house",
    });
  }

  const items: GearSuggestion[] = Array.from(byGearItemId.entries())
    .slice(0, 8)
    .map(([gearItemId, entry]) => ({
      gearItemId,
      name: entry.name,
      category: entry.category,
      dailyRate: dollars(entry.dailyRateCents),
      reason: entry.reason,
      projectCount: projectCountById.get(gearItemId) ?? 0,
    }));

  return { items };
}
