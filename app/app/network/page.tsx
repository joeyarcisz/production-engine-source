import { prisma } from "@/lib/prisma";
import NetworkPageClient, {
  type SerializedNetworkResource,
} from "./NetworkPageClient";

export const metadata = { title: "Network · Production Engine" };

// Curation surface for the tenant's extended network (GlmNetworkResource). This is the
// directory that grounds the /estimator "we've got you covered" step. Peer to
// Locations / Vendors: an external-resource directory producers maintain.
async function NetworkPage() {
  // Project to exactly the columns the client component maps below. Reading
  // whole rows at a 1,000-row cap is the shape lib/list-payload-scan.ts flags:
  // the browser gets a narrow payload but the query still hauls every column.
  const rows = await prisma.networkResource.findMany({
    where: { deletedAt: null },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 1000,
    select: {
      id: true,
      name: true,
      category: true,
      specialties: true,
      description: true,
      metroArea: true,
      city: true,
      state: true,
      tier: true,
      dayRateCents: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      website: true,
      notes: true,
    },
  });

  const resources: SerializedNetworkResource[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    specialties: r.specialties,
    description: r.description,
    metroArea: r.metroArea,
    city: r.city,
    state: r.state,
    tier: r.tier,
    dayRateCents: r.dayRateCents,
    contactName: r.contactName,
    contactEmail: r.contactEmail,
    contactPhone: r.contactPhone,
    website: r.website,
    notes: r.notes,
  }));

  return <NetworkPageClient initial={resources} />;
}

export default async function Scoped(...args: Parameters<typeof NetworkPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => NetworkPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
