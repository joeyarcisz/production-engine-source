import { prisma } from "@/lib/prisma";
import Link from "next/link";
import COIStatusChip from "@/components/admin/COIStatusChip";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { coiTriggerLabel } from "@/lib/pre-pro/coi-triggers";

export const metadata = { title: "COIs · Production Engine" };

async function COIQueue({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const { projectId } = await searchParams;

  // When a projectId is passed (e.g. from a project's Pre-Pro cockpit), scope
  // the list to that project. Without it, this is the cross-project queue.
  const scopedProject = projectId
    ? await prisma.project.findFirst({
        where: { id: projectId, deletedAt: null },
        select: { id: true, name: true },
      })
    : null;
  const scoped = scopedProject != null;

  const requests = await prisma.insuranceRequest.findMany({
    where: {
      project: { deletedAt: null },
      ...(scoped ? { projectId: scopedProject.id } : {}),
    },
    include: {
      project: { select: { id: true, name: true } },
      records: {
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  // COIRecord.insuranceRequestId is nullable, so a certificate can exist with no
  // request behind it. Listing requests alone made those rows structurally
  // invisible while the Pre-Pro hub tile still counted them, so the tile and the
  // list disagreed about a record that exists.
  const standaloneRecords = await prisma.cOIRecord.findMany({
    where: {
      insuranceRequestId: null,
      project: { deletedAt: null },
      ...(scoped ? { projectId: scopedProject.id } : {}),
    },
    include: { project: { select: { id: true, name: true } } },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  // Flatten: one row per COI record; if no records, still show the request row
  type Row = {
    key: string;
    projectId: string;
    projectTitle: string;
    trigger: string;
    description: string;
    status: string | null;
    statusChip: React.ReactNode;
    expires: string;
  };

  const rows: Row[] = [];
  for (const req of requests) {
    if (req.records.length === 0) {
      rows.push({
        key: req.id,
        projectId: req.project.id,
        projectTitle: req.project.name,
        trigger: coiTriggerLabel(req.triggerKind),
        description: req.description,
        status: null,
        statusChip: (
          <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-card-border text-chrome whitespace-nowrap">
            No records
          </span>
        ),
        expires: "",
      });
    } else {
      for (const r of req.records) {
        rows.push({
          key: r.id,
          projectId: req.project.id,
          projectTitle: req.project.name,
          trigger: coiTriggerLabel(req.triggerKind),
          description: req.description,
          status: r.status,
          statusChip: <COIStatusChip status={r.status} />,
          expires: r.expiresAt ? r.expiresAt.toISOString().slice(0, 10) : "",
        });
      }
    }
  }

  for (const record of standaloneRecords) {
    rows.push({
      key: record.id,
      projectId: record.project.id,
      projectTitle: record.project.name,
      trigger: "standalone",
      description: record.holderName,
      status: record.status,
      statusChip: <COIStatusChip status={record.status} />,
      expires: record.expiresAt ? record.expiresAt.toISOString().slice(0, 10) : "",
    });
  }

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            COIs
          </h1>
          <p className="text-xs text-muted mt-1">
            {scoped ? (
              <>
                Insurance requests and certificate records for {scopedProject.name}.{" "}
                <Link
                  href={`/app/production/projects/${scopedProject.id}/pre-pro/coi`}
                  className="text-chrome hover:text-steel underline"
                >
                  Request or record a COI
                </Link>
                {" · "}
                <Link href="/app/pre-pro/coi" className="text-chrome hover:text-steel underline">
                  View all projects
                </Link>
              </>
            ) : (
              "Insurance requests and certificate records across every active project."
            )}
          </p>
        </div>
        <nav className="flex gap-3 text-xs uppercase tracking-widest">
          <Link href="/app/pre-pro/holds" className="text-muted hover:text-steel">
            Holds
          </Link>
          <Link href="/app/pre-pro/bookings" className="text-muted hover:text-steel">
            Bookings
          </Link>
          <Link href="/app/pre-pro/permits" className="text-muted hover:text-steel">
            Permits
          </Link>
          <Link href="/app/pre-pro/travel" className="text-muted hover:text-steel">
            Travel
          </Link>
        </nav>
      </header>

      {rows.length === 0 ? (
        <p className="text-sm text-muted">
          No insurance requests on file. COIs are requested from a project&apos;s
          Pre-Pro COIs page.
        </p>
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                {!scoped && <th scope="col" className="py-2 px-4">Project</th>}
                <th scope="col" className={`py-2 pr-4${scoped ? " pl-4" : ""}`}>Needed for</th>
                <th scope="col" className="py-2">Description</th>
                <th scope="col" className="py-2">Status</th>
                <th scope="col" className="py-2 pr-4">Expires</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-card-border hover:bg-white/5">
                  {!scoped && (
                    <td className="py-2 px-4">
                      {/* Goes to the project's COI page, not back to a scoped
                          copy of this same queue. The old self-link made this
                          table a closed loop with no action at the end of it. */}
                      <Link
                        href={`/app/production/projects/${row.projectId}/pre-pro/coi`}
                        className="text-steel hover:underline"
                      >
                        {row.projectTitle}
                      </Link>
                      <ExampleRecordTag recordId={row.key} />
                    </td>
                  )}
                  <td className={`py-2 pr-4 text-chrome capitalize${scoped ? " pl-4" : ""}`}>
                    {row.trigger}
                    {scoped ? <ExampleRecordTag recordId={row.key} /> : null}
                  </td>
                  <td className="py-2">{row.description}</td>
                  <td className="py-2">{row.statusChip}</td>
                  <td className="py-2 text-muted pr-4">{row.expires}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof COIQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => COIQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
