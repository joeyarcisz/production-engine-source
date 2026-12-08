import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import { EXAMPLE_ID_PREFIX, isExampleRecordId } from "@/lib/example-project";
import HoldStatusChip from "@/components/admin/HoldStatusChip";
import PrePoPlaceHoldForm from "@/components/admin/PrePoPlaceHoldForm";
import ConfirmHoldButton from "@/components/admin/ConfirmHoldButton";
import ReleaseHoldButton from "@/components/admin/ReleaseHoldButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Project holds · Production Engine" };

export default async function ProjectHoldsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: {
        id: true,
        deletedAt: true,
        projectCrew: {
          select: {
            id: true,
            crewMemberId: true,
            name: true,
            crewMember: { select: { id: true, name: true } },
          },
        },
        projectCasts: {
          select: { castMember: { select: { id: true, name: true } } },
        },
        vendorCommitments: {
          where: { status: { not: "cancelled" } },
          select: { vendor: { select: { id: true, name: true } } },
        },
        projectLocations: {
          select: { location: { select: { id: true, name: true } } },
        },
      },
    });
    if (!project) notFound();
    const [holds, gearItems] = await Promise.all([
      prisma.hold.findMany({
        where: { projectId: id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.gearItem.findMany({
        where: { active: true, ...(isExampleRecordId(id) ? {} : { id: { not: { startsWith: EXAMPLE_ID_PREFIX } } }) },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);
    // A hold points at a directory record. A ProjectCrew row typed in by hand
    // has no CrewMember behind it, and the page used to fall back to the
    // person's NAME as the resource id, which the API then rejected as a
    // malformed cuid. The row now carries its own ProjectCrew id instead, and
    // the API resolves the directory record at hold time
    // (lib/people/crew-person-link.ts), so the option the page offers is an
    // option that works.
    const people = [
      ...project.projectCrew.map((row) => ({
        key: row.id,
        id: row.crewMember?.id ?? row.crewMemberId ?? "",
        projectCrewId: row.id,
        name: row.crewMember?.name ?? row.name,
      })),
      ...project.projectCasts.map((row) => ({
        key: row.castMember.id,
        id: row.castMember.id,
        name: row.castMember.name,
      })),
    ];
    const vendors = [
      ...new Map(
        project.vendorCommitments.map((row) => [row.vendor.id, row.vendor]),
      ).values(),
    ].map((vendor) => ({ key: vendor.id, id: vendor.id, name: vendor.name }));
    const locations = project.projectLocations.map((row) => ({
      key: row.location.id,
      id: row.location.id,
      name: row.location.name,
    }));
    const resourceNames = new Map(
      [...people, ...vendors, ...locations, ...gearItems]
        .filter((resource) => resource.id)
        .map((resource) => [resource.id, resource.name]),
    );
    const closed = isWrapReadOnly(project);
    return (
      <AdminPaperPage width="wide">
        <header className="mb-6">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            Pre-Pro: Holds
          </h1>
          <p className="mt-1 text-xs text-muted">
            Place and manage holds on crew, cast, vendors, locations, and gear
            items.
          </p>
        </header>
        {!closed && (
          <section className="mb-8">
            <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Place hold
            </h2>
            <PrePoPlaceHoldForm
              projectId={id}
              people={people}
              vendors={vendors}
              locations={locations}
              gearItems={gearItems.map((item) => ({
                key: item.id,
                id: item.id,
                name: item.name,
              }))}
            />
          </section>
        )}
        <section>
          <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Active holds ({holds.length})
          </h2>
          {!holds.length ? (
            <EmptyState
              title="No holds placed yet."
              detail="A hold is a soft claim on a person, a vendor, a location, or a gear item while the client is still deciding, so nobody else takes the date out from under you. Place hold above opens one. Confirm it and it becomes a booking; release it and the date goes back."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-card-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-card-border text-left text-chrome">
                    <th className="px-4 py-2">Who / what</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Dates</th>
                    <th className="py-2">Reason</th>
                    <th className="py-2 pr-4">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holds.map((hold) => (
                    <tr
                      key={hold.id}
                      className="border-b border-card-border hover:bg-white/5"
                    >
                      <td className="px-4 py-2">
                        {hold.resourceType.replaceAll("_", " ")} ·{" "}
                        {hold.resourceId
                          ? (resourceNames.get(hold.resourceId) ??
                            hold.resourceId.slice(0, 8))
                          : "Unassigned"}
                      </td>
                      <td className="py-2">
                        <HoldStatusChip status={hold.status} />
                      </td>
                      <td className="py-2 text-xs text-muted">
                        {hold.startDate?.toISOString().slice(0, 10) ?? ""} to{" "}
                        {hold.endDate?.toISOString().slice(0, 10) ?? ""}
                        {/* An expiry a producer sets and cannot see is an
                            expiry they cannot plan around, and it is what the
                            nightly sweep acts on. */}
                        {hold.expiresAt && (
                          <span className="mt-0.5 block">
                            option expires{" "}
                            {hold.expiresAt.toISOString().slice(0, 10)}
                          </span>
                        )}
                      </td>
                      <td className="max-w-xs truncate py-2 text-xs text-muted">
                        {hold.reason ?? ""}
                      </td>
                      <td className="py-2 pr-4">
                        {hold.status === "pending" ? (
                          <div className="flex gap-2">
                            <ConfirmHoldButton holdId={hold.id} />
                            <ReleaseHoldButton holdId={hold.id} />
                          </div>
                        ) : hold.status === "confirmed" ? (
                          <ReleaseHoldButton holdId={hold.id} />
                        ) : (
                          <span className="text-xs text-muted">
                            {hold.status.toLowerCase()}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </AdminPaperPage>
    );
  });
}
