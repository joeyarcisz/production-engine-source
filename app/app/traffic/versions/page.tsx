import { prisma } from "@/lib/prisma";
import Link from "next/link";
import VersionStatusChip from "@/components/admin/traffic/VersionStatusChip";
import DeliveryLaneBadge from "@/components/admin/traffic/DeliveryLaneBadge";
import RightsStateChip from "@/components/admin/traffic/RightsStateChip";
import { TrafficNav } from "@/components/admin/traffic/TrafficUi";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Post versions · Production Engine" };

async function VersionsQueue() {
  const versions = await prisma.versionVariant.findMany({
    where: { project: { deletedAt: null } },
    include: {
      deliverable: { select: { id: true, title: true } },
      project: { select: { id: true, name: true } },
      _count: { select: { qcPasses: true, trafficPackages: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Versions
          </h1>
          <p className="text-xs text-muted mt-1">
            Versions across active projects, sorted by most recently
            updated.
          </p>
        </div>
        <TrafficNav current="versions" />
      </header>

      {versions.length === 0 ? (
        <EmptyState
          title="No versions yet."
          detail="A version is one cut of one deliverable: its aspect, its platform, the file you actually sent. Versions hang off deliverables, so a project needs deliverables first, added on its Budget or Deliverables tab. Then add versions to them on that project's Post page."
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
                <th scope="col" className="py-2">Status</th>
                <th scope="col" className="py-2">Platform</th>
                <th scope="col" className="py-2">Rights</th>
                <th scope="col" className="py-2">Spec</th>
                <th scope="col" className="py-2">QC</th>
                <th scope="col" className="py-2">Packages</th>
                <th scope="col" className="py-2 pr-4">Updated</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr
                  key={v.id}
                  className="border-b border-card-border hover:bg-white/5"
                >
                  <td className="py-2 px-4">
                    <Link
                      href={`/app/production/projects/${v.project.id}/traffic`}
                      className="text-steel hover:underline"
                    >
                      {v.project.name}
                    </Link>
                    <ExampleRecordTag recordId={v.id} />
                  </td>
                  <td className="py-2 text-chrome">{v.deliverable.title}</td>
                  <td className="py-2">
                    <Link
                      href={`/app/production/projects/${v.project.id}/traffic/versions/${v.deliverable.id}`}
                      className="text-steel hover:underline"
                    >
                      {v.label}
                    </Link>
                  </td>
                  <td className="py-2">
                    <VersionStatusChip status={v.status} />
                  </td>
                  <td className="py-2">
                    <DeliveryLaneBadge lane={v.deliveryLane} />
                  </td>
                  <td className="py-2">
                    <RightsStateChip state={v.rightsState} />
                  </td>
                  <td className="py-2 text-xs text-chrome whitespace-nowrap">
                    {v.runtimeSeconds}s {v.aspectRatio} {v.language}
                  </td>
                  <td className="py-2 text-chrome">{v._count.qcPasses}</td>
                  <td className="py-2 text-chrome">
                    {v._count.trafficPackages}
                  </td>
                  <td className="py-2 text-muted pr-4">
                    {v.updatedAt.toISOString().slice(0, 10)}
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

export default async function Scoped(...args: Parameters<typeof VersionsQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => VersionsQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
