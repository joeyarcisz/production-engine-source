import { formatAdminDateIso } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import DeliveryLaneBadge from "@/components/admin/traffic/DeliveryLaneBadge";
import { TrafficNav } from "@/components/admin/traffic/TrafficUi";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXAMPLE_ROW_LABEL } from "@/lib/example-project";
import { postTileExampleNote, postTileWheres } from "@/lib/post-tiles";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";

export const metadata = { title: "Post · Production Engine" };

interface TileProps {
  label: string;
  value: string;
  urgent?: boolean;
  /** Example rows this tile's number leaves out, e.g. "+3 example". */
  exampleNote?: string | null;
}

function Tile({ label, value, urgent = false, exampleNote = null }: TileProps) {
  const valueColor = urgent ? "text-red-300" : "text-steel";
  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {label}
      </h3>
      <p
        className={`mt-2 text-3xl font-[family-name:var(--font-heading)] ${valueColor}`}
      >
        {value}
      </p>
      {exampleNote ? (
        <p
          className="mt-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted"
          title="Rows from the guided example. The number above counts only your own jobs."
        >
          {exampleNote}
        </p>
      ) : null}
    </div>
  );
}

async function TrafficQueue() {
  const now = new Date();
  // The four tiles below are workspace KPIs, not the lists under them, so
  // their numbers drop the guided example's own version/QC/rights/delivery
  // rows the same way every other money-or-count aggregate drops them; the
  // lists further down keep those rows and tag them. Each tile also counts the
  // example rows it dropped, with the same window and project rule
  // (lib/post-tiles.ts), and shows that count under its number.
  const real = postTileWheres("real", now);
  const example = postTileWheres("example", now);

  const [
    totalVersions,
    openQCPasses,
    rightsExpiringSoon,
    recentDeliveriesCount,
    exampleVersions,
    exampleOpenQCPasses,
    exampleRightsExpiringSoon,
    exampleRecentDeliveries,
    recentDeliveries,
    upcomingExpirations,
  ] = await Promise.all([
    prisma.versionVariant.count({ where: real.versions }),
    prisma.qCPass.count({ where: real.openQCPasses }),
    prisma.rightsWindow.count({ where: real.rightsExpiringSoon }),
    prisma.deliveryReceipt.count({ where: real.deliveriesLast7d }),
    prisma.versionVariant.count({ where: example.versions }),
    prisma.qCPass.count({ where: example.openQCPasses }),
    prisma.rightsWindow.count({ where: example.rightsExpiringSoon }),
    prisma.deliveryReceipt.count({ where: example.deliveriesLast7d }),
    prisma.deliveryReceipt.findMany({
      where: {
        trafficPackage: {
          versionVariant: { project: { deletedAt: null } },
        },
      },
      include: {
        trafficPackage: {
          select: {
            id: true,
            destination: true,
            versionVariant: {
              select: {
                id: true,
                label: true,
                status: true,
                deliveryLane: true,
                deliverable: { select: { id: true, title: true } },
                project: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { deliveredAt: "desc" },
      take: 10,
    }),
    prisma.rightsWindow.findMany({
      where: {
        project: OPEN_OR_CLOSED_PROJECT_WHERE,
        endsAt: { gte: now },
      },
      include: {
        deliverable: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { endsAt: "asc" },
      take: 10,
    }),
  ]);

  const note = (count: number) => postTileExampleNote(count, EXAMPLE_ROW_LABEL);

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Post
          </h1>
          <p className="text-xs text-muted mt-1">
            Every cut and version, the QC check on it, what went out and where, and when usage rights run out.
          </p>
        </div>
        <TrafficNav current="traffic" />
      </header>

      <section className="mb-8">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile
            label="Total versions"
            value={totalVersions.toString()}
            exampleNote={note(exampleVersions)}
          />
          <Tile
            label="Open QC passes"
            value={openQCPasses.toString()}
            exampleNote={note(exampleOpenQCPasses)}
          />
          <Tile
            label="Rights expiring 30d"
            value={rightsExpiringSoon.toString()}
            urgent={rightsExpiringSoon > 0}
            exampleNote={note(exampleRightsExpiringSoon)}
          />
          <Tile
            label="Deliveries last 7d"
            value={recentDeliveriesCount.toString()}
            exampleNote={note(exampleRecentDeliveries)}
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Recent deliveries
        </h2>
        {recentDeliveries.length === 0 ? (
          <EmptyState
            title="Nothing delivered yet."
            detail="A delivery confirmation is written when you record that a version went out: which cut, to which destination, on what date. This list shows the ten most recent. Open a deliverable on a project's Post page to log one."
            action={{ label: "Projects", href: "/app/production/projects" }}
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Project</th>
                  <th scope="col" className="py-2">Deliverable</th>
                  <th scope="col" className="py-2">Version</th>
                  <th scope="col" className="py-2">Platform</th>
                  <th scope="col" className="py-2">Destination</th>
                  <th scope="col" className="py-2 pr-4">Delivered</th>
                </tr>
              </thead>
              <tbody>
                {recentDeliveries.map((r) => {
                  const v = r.trafficPackage.versionVariant;
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-card-border hover:bg-white/5"
                    >
                      <td className="py-2 px-4">
                        <Link
                          href={`/app/production/projects/${v.project.id}/traffic`}
                          className="text-steel hover:underline"
                        >
                          {v.project.name}
                        </Link>
                        <ExampleRecordTag recordId={r.id} />
                      </td>
                      <td className="py-2 text-chrome">{v.deliverable.title}</td>
                      <td className="py-2 text-chrome">
                        <Link
                          href={`/app/production/projects/${v.project.id}/traffic/versions/${v.deliverable.id}`}
                          className="hover:underline"
                        >
                          {v.label}
                        </Link>
                      </td>
                      <td className="py-2">
                        <DeliveryLaneBadge lane={v.deliveryLane} />
                      </td>
                      <td className="py-2 text-xs">
                        <Link
                          href={`/app/traffic/receipts/${r.id}`}
                          className="text-steel hover:underline"
                        >
                          {r.trafficPackage.destination}
                        </Link>
                      </td>
                      <td className="py-2 text-muted pr-4">
                        {r.deliveredAt.toISOString().slice(0, 10)}
                      </td>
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
          Upcoming rights expirations
        </h2>
        {upcomingExpirations.length === 0 ? (
          <EmptyState
            title="No rights are expiring soon."
            detail="A rights window records what one deliverable is licensed for, in which territory, and until when. Nothing shows here until a window exists with an end date coming up, which is your warning to renew the licence or pull the asset. Open a window on a project's Post page."
            secondary={{ label: "All rights windows", href: "/app/traffic/rights" }}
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
                  <th scope="col" className="py-2 pr-4">Ends</th>
                </tr>
              </thead>
              <tbody>
                {upcomingExpirations.map((w) => (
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

export default async function Scoped(...args: Parameters<typeof TrafficQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => TrafficQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
