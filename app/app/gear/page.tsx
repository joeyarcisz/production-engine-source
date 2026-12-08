import { redirect } from "next/navigation";
import GearInventoryAdmin from "@/components/admin/GearInventoryAdmin";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getTenant } from "@/lib/tenant-context";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";

export const metadata = { title: "Gear · Production Engine" };

export const dynamic = "force-dynamic";
export default async function GearPage() {
  const scoped = await runPageInTenantScope(async () => ({
    canImport: holdsWorkspaceAdmin(getTenant()?.role),
    // Projected to exactly what GearInventoryAdmin declares. The gear list
    // is the one thing a project's equipment, holds and bookings pick from,
    // so the admin sorts and filters and edits in place across every item;
    // a row cap would hide stock rather than page it.
    items: await prisma.gearItem.findMany({
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        name: true,
        category: true,
        sku: true,
        dailyRateCents: true,
        quantity: true,
        description: true,
        ownerNotes: true,
        replacementValueCents: true,
        active: true,
      },
    }),
  }));
  if (!scoped) redirect("/sign-in");
  return <GearInventoryAdmin items={scoped.items} canImport={scoped.canImport} />;
}
