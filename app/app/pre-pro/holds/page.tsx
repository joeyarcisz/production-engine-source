import { prisma } from "@/lib/prisma";
import { bookingResourceTypeLabel } from "@/lib/booking-resource";
import Link from "next/link";
import { redirect } from "next/navigation";
import HoldStatusChip from "@/components/admin/HoldStatusChip";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Holds · Production Engine" };

export default async function HoldsQueue() {
  const holds = await runPageInTenantScope(() =>
    prisma.hold.findMany({
      where: { OR: [{ projectId: null }, { project: { deletedAt: null } }] },
      include: {
        project: { select: { id: true, name: true } },
        ownerUser: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
  );
  if (!holds) redirect("/sign-in");

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">Holds</h1>
          <p className="text-xs text-muted mt-1">Crew, cast, vendor, location, and gear holds across every active project.</p>
        </div>
        <PreProNav />
      </header>

      {holds.length === 0 ? (
        <EmptyState
          title="No active holds."
          detail="A hold is a soft claim on a person or a piece of gear before the job is confirmed, so nobody else takes the date while the client decides. Place one on a project's Pre-Pro tab under Holds, then confirm it and it becomes a booking. Accepting a gear suggestion from the cinematography plan places one too."
          action={{ label: "Projects", href: "/app/production/projects" }}
          secondary={{ label: "Bookings", href: "/app/pre-pro/bookings" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-chrome border-b border-card-border"><th scope="col" className="py-2 px-4">Project</th><th scope="col" className="py-2">Who / what</th><th scope="col" className="py-2">Status</th><th scope="col" className="py-2">Owner</th><th scope="col" className="py-2 pr-4">Opened</th></tr></thead>
            <tbody>
              {holds.map((hold) => (
                <tr key={hold.id} className="border-b border-card-border hover:bg-white/5">
                  <td className="py-2 px-4">
                    {hold.project ? <Link href={`/app/production/projects/${hold.project.id}/pre-pro/holds`} className="text-steel hover:underline">{hold.project.name}</Link> : <span className="text-muted">Rental hold</span>}
                    <ExampleRecordTag recordId={hold.id} />
                  </td>
                  <td className="py-2">{bookingResourceTypeLabel(hold.resourceType)} {hold.resourceId ? `· ${hold.resourceId.slice(0, 8)}` : ""}</td>
                  <td className="py-2"><HoldStatusChip status={hold.status} /></td>
                  <td className="py-2">{hold.ownerUser?.name ?? ""}</td>
                  <td className="py-2 text-muted pr-4">{hold.createdAt.toISOString().slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

function PreProNav() {
  return <nav className="flex gap-3 text-xs uppercase tracking-widest"><Link href="/app/pre-pro/bookings" className="text-muted hover:text-steel">Bookings</Link><Link href="/app/pre-pro/permits" className="text-muted hover:text-steel">Permits</Link><Link href="/app/pre-pro/coi" className="text-muted hover:text-steel">COIs</Link><Link href="/app/pre-pro/travel" className="text-muted hover:text-steel">Travel</Link></nav>;
}
