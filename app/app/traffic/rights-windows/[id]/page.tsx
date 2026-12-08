import { notFound, redirect } from "next/navigation";
import { isoDayInZone } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { rightsWindowDeleteBlock } from "@/lib/traffic-guards";
import {
  acknowledgedByClause,
  expirationAlertState,
  loadAcknowledgerNames,
} from "@/lib/traffic/expiration-alert-view";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";

export const metadata = { title: "Rights window · Production Engine" };

export const dynamic = "force-dynamic";

export default async function RightsWindowDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const window = await prisma.rightsWindow.findFirst({
      where: { id },
      include: {
        deliverable: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
        expirationEvents: { orderBy: { daysBefore: "desc" } },
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session", so
    // a bare null here would make a missing window indistinguishable from a
    // signed-out caller and bounce a valid producer to /sign-in. Absence gets
    // its own shape. See app/app/vendors/[id]/page.tsx.
    if (!window) return { window: null } as const;
    // Loaded inside the scope: AuthUser is scoped, and the acknowledger's
    // name is what goes on screen in place of a raw user id.
    const ackNames = await loadAcknowledgerNames(window.expirationEvents);
    // The page renders after this scope unwinds, where formatAdminDateIso
    // would fall back to UTC, so the zone is carried out explicitly.
    const timeZone = await getTenantTimeZone();
    return { window, ackNames, timeZone };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace. findFirst answers nothing for both.
  if (!scoped.window) notFound();
  const { window, ackNames, timeZone } = scoped;
  // Every date here is an instant, printed as the workspace's day like the
  // rights lists and the wrap packet print it. The UTC day named the day after
  // for anything stored in a US evening, so this page and the rights list
  // disagreed about when a licence ends. The edit fields are seeded the same
  // way, and the PATCH reads a picked day back in the same zone.
  const isoDay = (value: Date) => isoDayInZone(value, timeZone);
  const now = new Date();
  const backHref = `/app/production/projects/${window.project.id}/traffic/rights`;

  const acknowledged = window.expirationEvents.filter(
    (event) => event.acknowledgedAt !== null,
  );
  // The same rule the DELETE handler will apply.
  const block = rightsWindowDeleteBlock({
    acknowledgedEventCount: acknowledged.length,
    mediaScope: window.mediaScope,
    territory: window.territory,
  });

  return (
    <TrafficDetailShell
      kicker="Rights window"
      title={`${window.mediaScope} / ${window.territory}`}
      subtitle={`On ${window.deliverable.title}`}
      backHref={backHref}
      backLabel="Back to project rights"
      facts={[
        { label: "Project", value: window.project.name },
        { label: "Deliverable", value: window.deliverable.title },
        { label: "Starts", value: isoDay(window.startsAt) },
        { label: "Ends", value: isoDay(window.endsAt) },
      ]}
    >
      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel mb-2">
          Expiration alerts ({window.expirationEvents.length})
        </h2>
        {window.expirationEvents.length === 0 ? (
          <p className="text-xs text-muted">None on this window.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {window.expirationEvents.map((event) => {
              // Due-ness comes from this window's end date rather than from
              // firedAt, so the alert reads honestly in a workspace whose
              // nightly sweep has never run. See
              // lib/traffic/expiration-alert-view.
              const { needsAction } = expirationAlertState(
                event,
                window.endsAt,
                now,
              );
              return (
                <li key={event.id} className="text-xs text-chrome">
                  <span className="text-steel">{event.daysBefore}d before</span>
                  {event.acknowledgedAt ? (
                    <span className="text-muted">
                      {" "}
                      acknowledged {isoDay(event.acknowledgedAt)}
                      {acknowledgedByClause(event, ackNames)}
                    </span>
                  ) : needsAction ? (
                    <span className="text-red-300">
                      {" "}
                      due now, not yet acknowledged
                    </span>
                  ) : (
                    <span className="text-muted"> scheduled</span>
                  )}
                  {event.firedAt ? (
                    <span className="text-muted">
                      {" "}
                      · alerted {isoDay(event.firedAt)}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          Alerts open 60, 30 and 7 days before the end date. Acknowledge one
          to record that somebody has dealt with it. Moving the end date
          rebuilds the alerts nobody has touched yet.
        </p>
      </section>

      <TrafficRecordActions
        endpoint={`/api/traffic/rights-windows/${window.id}`}
        backHref={backHref}
        resourceLabel="rights window"
        editable
        fields={[
          {
            name: "mediaScope",
            label: "Media scope",
            type: "text",
            value: window.mediaScope,
            required: true,
          },
          {
            name: "territory",
            label: "Territory",
            type: "text",
            value: window.territory,
            required: true,
          },
          {
            name: "startsAt",
            label: "Starts",
            type: "date",
            value: isoDay(window.startsAt),
            required: true,
          },
          {
            name: "endsAt",
            label: "Ends",
            type: "date",
            value: isoDay(window.endsAt),
            required: true,
          },
          {
            name: "renewalTerms",
            label: "Renewal terms",
            type: "textarea",
            value: window.renewalTerms ?? "",
          },
          {
            name: "notes",
            label: "Notes",
            type: "textarea",
            value: window.notes ?? "",
          },
        ]}
        deleteConsequence={`Removes the ${window.mediaScope} / ${window.territory} window from ${window.deliverable.title}, along with its ${window.expirationEvents.length} pending expiration alert${window.expirationEvents.length === 1 ? "" : "s"}. Nobody has acknowledged an alert on this window.`}
        deleteBlockedReason={block.reason}
      />
    </TrafficDetailShell>
  );
}
