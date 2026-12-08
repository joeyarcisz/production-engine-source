import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import CrewMemberForm from "@/components/admin/CrewMemberForm";
import ActivityTimeline from "@/components/admin/ActivityTimeline";
import LogActivityForm from "@/components/admin/LogActivityForm";
import CrewDocumentsSection from "@/components/documents/CrewDocumentsSection";
import EmailCompose from "@/components/admin/EmailCompose";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import type { CRMCrewMember } from "@/lib/crm-types";

export const metadata = { title: "Crew member · Production Engine" };

export default async function EditCrewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    const [row, activities] = await Promise.all([
      // deletedAt: null matches the roster (app/app/crew/page.tsx) and the
      // DELETE handler, which soft-deletes rather than cascading into
      // Bookings, Holds and StartworkPackets. Without it a deleted crew
      // member kept a live, editable detail page.
      prisma.crewMember.findFirst({ where: { id, deletedAt: null } }),
      prisma.activity.findMany({
        where: { crewMemberId: id },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    if (!row) notFound();
    const {
      dayRateCents,
      kitFeeCents,
      dayRateLowCents,
      dayRateHighCents,
      ...crew
    } = row;
    const serialized: CRMCrewMember = {
      ...crew,
      dayRate: dayRateCents == null ? null : dayRateCents / 100,
      kitFee: kitFeeCents == null ? null : kitFeeCents / 100,
      dayRateLow: dayRateLowCents == null ? null : dayRateLowCents / 100,
      dayRateHigh: dayRateHighCents == null ? null : dayRateHighCents / 100,
      lastBooked: crew.lastBooked?.toISOString() ?? null,
      lastVerifiedAt: crew.lastVerifiedAt?.toISOString() ?? null,
      deletedAt: crew.deletedAt?.toISOString() ?? null,
      createdAt: crew.createdAt.toISOString(),
      updatedAt: crew.updatedAt.toISOString(),
    };
    return (
      <AdminPaperPage width="standard">
        <AdminPaperHeader title={row.name} summary="Crew member" />
        {(row.phone || row.personId) && (
          <div className="flex flex-wrap items-center gap-4">
            {row.phone && (
              <a
                href={`tel:${row.phone}`}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
              >
                Call {row.phone}
              </a>
            )}
            {row.personId && (
              <Link
                href={`/app/people/${row.personId}`}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
              >
                View Contact
              </Link>
            )}
          </div>
        )}
        <CrewMemberForm crew={serialized} />
        {row.email ? (
          <EmailCompose
            contactId={row.id}
            contactEmail={row.email}
            contactName={row.name}
            contactStage=""
            crewMode
            crewMemberId={row.id}
          />
        ) : null}
        <CrewDocumentsSection crewMemberId={row.id} crewMemberName={row.name} />
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Activity
            </h2>
          </div>
          <div className="dashboard-card-body space-y-6">
            <LogActivityForm crewMemberId={row.id} />
            <ActivityTimeline
              activities={activities.map((activity) => ({
                ...activity,
                metadata: activity.metadata as Record<string, unknown> | null,
                createdAt: activity.createdAt.toISOString(),
              }))}
            />
          </div>
        </div>
      </AdminPaperPage>
    );
  });
}
