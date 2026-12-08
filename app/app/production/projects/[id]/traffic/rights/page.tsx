import { prisma } from "@/lib/prisma";
import { formatAdminDateIso } from "@/lib/dates";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import Link from "next/link";
import PostSubTabs from "@/components/admin/traffic/PostSubTabs";
import RightsWindowForm from "@/components/admin/traffic/RightsWindowForm";
import AckExpirationButton from "@/components/admin/traffic/AckExpirationButton";
import {
  acknowledgedByClause,
  expirationAlertState,
  loadAcknowledgerNames,
} from "@/lib/traffic/expiration-alert-view";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Post rights · Production Engine" };

function daysRemaining(endsAt: Date, now: Date): number {
  return Math.ceil((endsAt.getTime() - now.getTime()) / 86_400_000);
}

function daysClass(days: number): string {
  if (days < 7) return "text-red-300";
  if (days < 30) return "text-yellow-300";
  return "text-steel";
}

async function ProjectRightsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: {
      id: true,
      name: true,
      status: true,
      deletedAt: true,
      deliverableItems: {
        select: { id: true, title: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!project) notFound();

  const now = new Date();
  const rightsWindows = await prisma.rightsWindow.findMany({
    where: { projectId: id },
    include: {
      deliverable: { select: { id: true, title: true } },
      expirationEvents: {
        orderBy: { daysBefore: "desc" },
      },
    },
    orderBy: { endsAt: "asc" },
  });

  const ackNames = await loadAcknowledgerNames(
    rightsWindows.flatMap((w) => w.expirationEvents),
  );

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Post: Rights
        </h1>
      </header>

      <PostSubTabs projectId={project.id} activeView="rights" />

      {!isWrapReadOnly(project) && (
        <section className="mb-8">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Open rights window
          </h2>
          {project.deliverableItems.length === 0 ? (
            <p className="text-xs text-muted">
              Add a deliverable first before opening a rights window.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {project.deliverableItems.map((d) => (
                <details
                  key={d.id}
                  className="border border-card-border rounded-md p-3 bg-card"
                >
                  <summary className="text-sm text-steel cursor-pointer">
                    {d.title}
                  </summary>
                  <div className="mt-3">
                    <RightsWindowForm
                      deliverableId={d.id}
                      projectId={project.id}
                    />
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      )}

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Rights windows ({rightsWindows.length})
        </h2>
        {rightsWindows.length === 0 ? (
          <EmptyState
            title="No rights windows on this project."
            detail="A rights window is what one deliverable is licensed for: the media scope, the territory, and the dates it runs between. Open one above against the deliverable it covers. Until a window exists nothing warns you before a licence lapses, and the cross-project expiry list stays blank."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {rightsWindows.map((w) => {
              const days = daysRemaining(w.endsAt, now);
              return (
                <li
                  key={w.id}
                  className="border border-card-border rounded-md p-4 bg-card"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                    <div>
                      <Link
                        href={`/app/traffic/rights-windows/${w.id}`}
                        className="text-sm text-steel hover:underline"
                      >
                        {w.deliverable.title}{" "}
                        <span className="text-muted">·</span> {w.mediaScope}{" "}
                        <span className="text-muted">·</span> {w.territory}
                      </Link>
                      <p className="text-[10px] uppercase tracking-widest text-muted">
                        {formatAdminDateIso(w.startsAt)} to{" "}
                        {formatAdminDateIso(w.endsAt)}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-[family-name:var(--font-heading)] ${daysClass(days)}`}
                    >
                      {days >= 0 ? `${days}d remaining` : "Expired"}
                    </span>
                  </div>

                  {w.renewalTerms && (
                    <p className="text-xs text-chrome mb-2">{w.renewalTerms}</p>
                  )}

                  {w.expirationEvents.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[10px] uppercase tracking-widest text-muted mb-2">
                        Expiry reminders
                      </p>
                      <ul className="flex flex-col gap-1">
                        {w.expirationEvents.map((ev) => {
                          // Derived from the window's end date, NOT from
                          // firedAt: the nightly sweep raises the alert into
                          // the activity feed, but a workspace whose cron has
                          // never run still has to see that its licence is
                          // running out. See lib/traffic/expiration-alert-view.
                          const { due, needsAction } = expirationAlertState(
                            ev,
                            w.endsAt,
                            now,
                          );
                          return (
                            <li
                              key={ev.id}
                              className="border border-card-border rounded p-2 text-xs flex items-center justify-between gap-2 flex-wrap"
                            >
                              <div>
                                <span className="text-steel">
                                  {ev.daysBefore}d before
                                </span>
                                {ev.firedAt ? (
                                  <span className="text-muted">
                                    {" "}
                                    · sent{" "}
                                    {formatAdminDateIso(ev.firedAt)}
                                  </span>
                                ) : (
                                  <span className="text-muted">
                                    {due ? " · due" : " · scheduled"}
                                  </span>
                                )}
                                {ev.acknowledgedAt && (
                                  <span className="text-muted">
                                    {" "}
                                    · seen{" "}
                                    {formatAdminDateIso(ev.acknowledgedAt)}
                                    {acknowledgedByClause(ev, ackNames)}
                                  </span>
                                )}
                              </div>
                              {needsAction ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-red-500/20 text-red-300">
                                    Action needed
                                  </span>
                                  {/* Kept live on a closed job: acknowledging a rights expiry tends a live obligation that outlives the job. */}
                                  <AckExpirationButton eventId={ev.id} />
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof ProjectRightsPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectRightsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
