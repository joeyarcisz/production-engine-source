import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { notFound } from "next/navigation";
import Link from "next/link";
import ShootCockpitSummary from "@/components/admin/shoot/ShootCockpitSummary";
import DailyCommandCard from "@/components/admin/shoot/DailyCommandCard";
import { formatAdminDate } from "@/lib/dates";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Shoot · Production Engine" };

async function ShootCockpit({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // PE seam: donor Project.title is Project.name here (module 3). A closed
  // job still reads here (getReadableProject), same as every other Shoot
  // page; this page has no write controls of its own to hide.
  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday.getTime() + 86_400_000);

  const todaysDpr = await prisma.dailyProductionReport.findFirst({
    where: {
      projectId: id,
      shootDate: { gte: startOfToday, lt: startOfTomorrow },
    },
    select: { id: true, shootDate: true },
  });

  const fallbackDpr = todaysDpr
    ? null
    : await prisma.dailyProductionReport.findFirst({
        where: { projectId: id },
        orderBy: { shootDate: "desc" },
        select: { id: true, shootDate: true },
      });

  const featuredDpr = todaysDpr ?? fallbackDpr;

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Shoot
        </h1>
        <p className="text-xs text-muted mt-1">
          Shoot day, DPRs, hot costs, issues.
        </p>
      </header>

      <section className="mb-8">
        <ShootCockpitSummary projectId={project.id} />
      </section>

      <section className="mb-8 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            {todaysDpr
              ? "Today's shoot day"
              : featuredDpr
              ? "Most recent shoot day"
              : "Shoot day"}
          </h2>
          {featuredDpr && (
            <Link
              href={`/app/production/projects/${project.id}/shoot/dprs/${featuredDpr.id}`}
              className="text-xs uppercase tracking-widest text-muted hover:text-steel"
            >
              Open DPR ({formatAdminDate(featuredDpr.shootDate)})
            </Link>
          )}
        </div>

        {featuredDpr ? (
          <DailyCommandCard projectId={project.id} dprId={featuredDpr.id} />
        ) : (
          <div className="border border-card-border rounded-md p-6 bg-card text-center">
            <p className="text-sm text-steel">No DPRs logged yet.</p>
            <p className="text-xs text-muted mt-2">
              Create a call sheet, then start a DPR from it.
            </p>
            <Link
              href={`/app/production/projects/${project.id}?tab=callsheets`}
              className="mt-3 inline-block px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest"
            >
              Open call sheets
            </Link>
          </div>
        )}
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Shoot logs
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Link
            href={`/app/production/projects/${project.id}/shoot/dprs`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              DPRs
            </h3>
            <p className="text-xs text-muted mt-1">
              All daily production reports for this project.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/shoot/hot-costs`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Hot costs
            </h3>
            <p className="text-xs text-muted mt-1">
              Unbudgeted charges on this project.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/shoot/issues`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Issues
            </h3>
            <p className="text-xs text-muted mt-1">
              Incident and safety log for this project.
            </p>
          </Link>
          <div className="border border-card-border rounded-md p-4 bg-card opacity-70">
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Weather
            </h3>
            <p className="text-xs text-muted mt-1">
              Weather events are logged inside each DPR detail page.
            </p>
          </div>
        </div>
      </section>
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ShootCockpitScoped(...args: Parameters<typeof ShootCockpit>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ShootCockpit(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
