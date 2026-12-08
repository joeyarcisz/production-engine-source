import { prisma } from "@/lib/prisma";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";
import { formatAdminDateIso } from "@/lib/dates";
import Link from "next/link";
import { TrafficNav } from "@/components/admin/traffic/TrafficUi";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Post rights · Production Engine" };

function daysRemaining(endsAt: Date, now: Date): number {
  return Math.ceil((endsAt.getTime() - now.getTime()) / 86_400_000);
}

function daysClass(days: number): string {
  if (days < 7) return "text-red-300";
  if (days < 30) return "text-yellow-300";
  return "text-steel";
}

async function RightsQueue() {
  const now = new Date();
  const ninetyDaysOut = new Date(now.getTime() + 90 * 86_400_000);

  const [upcomingExpirations, allWindows] = await Promise.all([
    prisma.rightsWindow.findMany({
      where: {
        // Rights outlive the job: a closed job's windows still run out.
        project: OPEN_OR_CLOSED_PROJECT_WHERE,
        endsAt: { gte: now, lte: ninetyDaysOut },
      },
      include: {
        deliverable: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { endsAt: "asc" },
    }),
    prisma.rightsWindow.findMany({
      where: { project: OPEN_OR_CLOSED_PROJECT_WHERE },
      include: {
        deliverable: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { endsAt: "asc" },
      take: 100,
    }),
  ]);

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Rights
          </h1>
          <p className="text-xs text-muted mt-1">
            Rights windows across active projects. Expirations sorted soonest
            first.
          </p>
        </div>
        <TrafficNav current="rights" />
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Rights expirations next 90 days
        </h2>
        {upcomingExpirations.length === 0 ? (
          <EmptyState
            title="Nothing expires in the next ninety days."
            detail="This is the renewal warning list. A window only lands here once its end date is inside the ninety-day horizon, so an empty list means either no rights windows exist yet or none is close to running out. The full set is below."
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Project</th>
                  <th scope="col" className="py-2">Deliverable</th>
                  <th scope="col" className="py-2">Scope</th>
                  <th scope="col" className="py-2">Territory</th>
                  <th scope="col" className="py-2">Ends</th>
                  <th scope="col" className="py-2 pr-4">Days remaining</th>
                </tr>
              </thead>
              <tbody>
                {upcomingExpirations.map((w) => {
                  const days = daysRemaining(w.endsAt, now);
                  return (
                    <tr
                      key={w.id}
                      className="border-b border-card-border hover:bg-white/5"
                    >
                      <td className="py-2 px-4">
                        <Link
                          href={`/app/production/projects/${w.project.id}/traffic/rights`}
                          className="text-steel hover:underline"
                        >
                          {w.project.name}
                        </Link>
                        <ExampleRecordTag recordId={w.id} />
                      </td>
                      <td className="py-2 text-chrome">{w.deliverable.title}</td>
                      <td className="py-2 text-chrome">{w.mediaScope}</td>
                      <td className="py-2 text-chrome">{w.territory}</td>
                      <td className="py-2 text-muted">
                        {formatAdminDateIso(w.endsAt)}
                      </td>
                      <td className={`py-2 pr-4 ${daysClass(days)}`}>{days}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          All active rights windows
        </h2>
        {allWindows.length === 0 ? (
          <EmptyState
            title="No rights windows yet."
            detail="A rights window is what you sold the client: the media scope, the territory, and the dates the licence runs. It attaches to one deliverable, so the deliverable has to exist first. Open a window on a project's Post page under Rights and it is tracked here until it expires."
            action={{ label: "Projects", href: "/app/production/projects" }}
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Project</th>
                  <th scope="col" className="py-2">Deliverable</th>
                  <th scope="col" className="py-2">Scope</th>
                  <th scope="col" className="py-2">Territory</th>
                  <th scope="col" className="py-2">Starts</th>
                  <th scope="col" className="py-2 pr-4">Ends</th>
                </tr>
              </thead>
              <tbody>
                {allWindows.map((w) => (
                  <tr
                    key={w.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${w.project.id}/traffic/rights`}
                        className="text-steel hover:underline"
                      >
                        {w.project.name}
                      </Link>
                      <ExampleRecordTag recordId={w.id} />
                    </td>
                    <td className="py-2 text-chrome">{w.deliverable.title}</td>
                    <td className="py-2">
                      <Link
                        href={`/app/traffic/rights-windows/${w.id}`}
                        className="text-steel hover:underline"
                      >
                        {w.mediaScope}
                      </Link>
                    </td>
                    <td className="py-2 text-chrome">{w.territory}</td>
                    <td className="py-2 text-muted">
                      {formatAdminDateIso(w.startsAt)}
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {formatAdminDateIso(w.endsAt)}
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
}

export default async function Scoped(...args: Parameters<typeof RightsQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => RightsQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
