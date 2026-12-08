import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import Link from "next/link";
import DPRStatusChip from "@/components/admin/shoot/DPRStatusChip";
import { formatAdminDateIso } from "@/lib/dates";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatTime } from "@/lib/printable-helpers";

export const metadata = { title: "Daily production reports · Production Engine" };

async function ProjectDPRsList({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // PE seam: donor Project.title is Project.name here (module 3). A closed
  // job still reads here (getReadableProject); it just loses "Start a shoot
  // day" below.
  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  // Defense in depth: scope to an open-or-closed project even though the
  // page-top check already 404s a project moved to Deleted (review
  // recommendation).
  const dprs = await prisma.dailyProductionReport.findMany({
    where: {
      projectId: id,
      project: OPEN_OR_CLOSED_PROJECT_WHERE,
    },
    include: {
      callSheet: { select: { id: true, callTime: true } },
      _count: {
        select: { setups: true, mealEvents: true, hotCosts: true, issues: true },
      },
    },
    orderBy: [{ shootDate: "desc" }, { updatedAt: "desc" }],
  });

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Shoot: DPRs
          </h1>
          <p className="text-xs text-muted mt-1">
            Daily production reports for this project.
          </p>
        </div>
        {!readOnly && (
          <Link
            href={`/app/production/projects/${id}/shoot/dprs/new`}
            className="min-h-[44px] flex items-center px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest"
          >
            Start a shoot day
          </Link>
        )}
      </header>

      {dprs.length === 0 ? (
        <EmptyState
          title="No DPRs logged yet."
          detail="A daily production report is the record of one shoot day: when you called, what you shot, meal breaks, hot costs, set issues, and weather. Start a shoot day above opens one for a date, and the hot-cost and set-issue pages under Shoot read from whatever you log on it."
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Shoot date</th>
                <th scope="col" className="py-2">Status</th>
                <th scope="col" className="py-2">Call</th>
                <th scope="col" className="py-2">Setups</th>
                <th scope="col" className="py-2">Meals</th>
                <th scope="col" className="py-2">Hot costs</th>
                <th scope="col" className="py-2">Issues</th>
                <th scope="col" className="py-2 pr-4">Updated</th>
              </tr>
            </thead>
            <tbody>
              {dprs.map((d) => (
                <tr key={d.id} className="border-b border-card-border hover:bg-white/5">
                  <td className="py-2 px-4">
                    <Link
                      href={`/app/production/projects/${project.id}/shoot/dprs/${d.id}`}
                      className="text-steel hover:underline"
                    >
                      {formatAdminDateIso(d.shootDate)}
                    </Link>
                  </td>
                  <td className="py-2">
                    <DPRStatusChip status={d.status} />
                  </td>
                  <td className="py-2 text-muted">{formatTime(d.callSheet?.callTime) ?? ""}</td>
                  <td className="py-2 text-chrome">{d._count.setups}</td>
                  <td className="py-2 text-chrome">{d._count.mealEvents}</td>
                  <td className="py-2 text-chrome">{d._count.hotCosts}</td>
                  <td className="py-2 text-chrome">{d._count.issues}</td>
                  <td className="py-2 text-muted pr-4">
                    {formatAdminDateIso(d.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectDPRsListScoped(...args: Parameters<typeof ProjectDPRsList>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectDPRsList(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
