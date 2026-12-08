import { prisma } from "@/lib/prisma";
import { ownerLabel, resolveOwnerNames } from "@/lib/owner-user";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import ArchiveRecordForm from "@/components/admin/wrap/ArchiveRecordForm";
import { KIND_LABELS } from "@/components/admin/wrap/archive-kinds";
import VerifyArchiveButton from "@/components/admin/wrap/VerifyArchiveButton";
import { WRAP_PRESERVE_SET_CATEGORIES } from "@/lib/wrap-packet";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatAdminDateIso } from "@/lib/dates";

export const metadata = { title: "Wrap archive · Production Engine" };

const PRESERVE_SET_LABELS: Record<
  (typeof WRAP_PRESERVE_SET_CATEGORIES)[number],
  string
> = {
  budget: "Budget",
  cos: "Change orders",
  matrix: "Deliverable matrix",
  rights: "Rights proof",
  schedule: "Schedule and call sheets",
  dprs: "DPRs and wrap summaries",
  delivery_log: "Delivery log",
  masters: "Final masters",
  archive_note: "Archive note",
};

interface ArchiveRecordForCoverage {
  id: string;
  label: string;
  preserveSet: unknown;
}

/**
 * For each KB preserve-set category, find the archive records that declare
 * they contain that category. Returns a map keyed by category with the list
 * of record labels covering it.
 */
function computeCoverage(
  records: ArchiveRecordForCoverage[],
): Map<string, string[]> {
  const coverage = new Map<string, string[]>();
  for (const cat of WRAP_PRESERVE_SET_CATEGORIES) {
    coverage.set(cat, []);
  }
  for (const r of records) {
    const raw = r.preserveSet;
    if (!Array.isArray(raw)) continue;
    for (const entry of raw) {
      if (typeof entry !== "string") continue;
      if (coverage.has(entry)) {
        coverage.get(entry)!.push(r.label);
      }
    }
  }
  return coverage;
}

// The workspace's calendar day, not the UTC one: a copy verified at 9 PM in
// Chicago reads as that day, not the next. runPageInTenantScope below stamps
// TenantConfig.ianaTimezone into the scope that formatAdminDateIso reads.
function formatDate(d: Date | null): string {
  if (!d) return "--";
  return formatAdminDateIso(d);
}

// preserveSet is stored as a JSON string array, so an entry that predates a
// category rename, or is otherwise unrecognized, falls back to itself rather
// than disappearing.
function preserveSetLabel(value: string): string {
  return (PRESERVE_SET_LABELS as Record<string, string>)[value] ?? value;
}

async function ProjectWrapArchivePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because these records are the artifacts OF closing.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const records = await prisma.archiveRecord.findMany({
    where: { projectId: id },
    include: {
    },
    orderBy: { createdAt: "asc" },
  });

  const coverage = computeCoverage(records);

  // verifiedByUserId is an AuthUser id (POST .../archive-records/[id]/verify
  // stores session.id), so the Verified cell resolves it to that person's
  // name. It used to print the first eight characters of the raw id, which
  // named nobody: the guided example seeded "example-producer" and the cell
  // read "by user example-". ownerLabel prints an id that resolves to nobody
  // as stored, which is the honest reading for a legacy free-text value.
  const verifierNames = await resolveOwnerNames(
    records.map((r) => r.verifiedByUserId),
  );

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={(project.closedAt ?? project.deletedAt)?.toISOString() ?? null}
        />
      )}
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Wrap: Archive
        </h1>
        <p className="text-xs text-muted mt-1">
          Every wrap packet must reference storage for the nine things every
          job should archive.
        </p>
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Archive checklist
        </h2>
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Category</th>
                <th scope="col" className="py-2">Covered</th>
                <th scope="col" className="py-2 pr-4">Which records</th>
              </tr>
            </thead>
            <tbody>
              {WRAP_PRESERVE_SET_CATEGORIES.map((cat) => {
                const labels = coverage.get(cat) ?? [];
                const isCovered = labels.length > 0;
                return (
                  <tr
                    key={cat}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4 text-steel">
                      {PRESERVE_SET_LABELS[cat]}
                    </td>
                    <td className="py-2">
                      {isCovered ? (
                        <span className="text-emerald-300 text-[10px] uppercase tracking-widest">
                          Covered
                        </span>
                      ) : (
                        <span className="text-red-300 text-[10px] uppercase tracking-widest">
                          Missing
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-chrome text-xs pr-4">
                      {isCovered ? labels.join(", ") : "--"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Add an archive record
        </h2>
        <ArchiveRecordForm projectId={project.id} />
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Archive records
        </h2>
        {records.length === 0 ? (
          <EmptyState
            title="No archive records yet."
            detail="An archive record says where one copy of this job now lives: which drive or bucket, the path on it, which of the preserve-set categories it covers, and whether anyone has verified it since. Add an archive record above writes the first, and the coverage table at the top of this page fills in as each category gets claimed."
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Kind</th>
                  <th scope="col" className="py-2">Label</th>
                  <th scope="col" className="py-2">Path</th>
                  <th scope="col" className="py-2">Preserve set</th>
                  <th scope="col" className="py-2">Verified</th>
                  <th scope="col" className="py-2 pr-4">Action</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const preserveList = Array.isArray(r.preserveSet)
                    ? (r.preserveSet as unknown[]).filter(
                        (v): v is string => typeof v === "string",
                      )
                    : [];
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-card-border hover:bg-white/5"
                    >
                      <td className="py-2 px-4 text-steel">
                        {KIND_LABELS[r.kind]}
                      </td>
                      <td className="py-2 text-chrome">{r.label}</td>
                      <td className="py-2 text-chrome text-xs break-all max-w-sm">
                        {r.path}
                      </td>
                      <td className="py-2 text-chrome text-xs">
                        {preserveList.length > 0
                          ? preserveList.map(preserveSetLabel).join(", ")
                          : "--"}
                      </td>
                      <td className="py-2 text-muted text-xs">
                        {r.verifiedAt
                          ? `${formatDate(r.verifiedAt)}${
                              r.verifiedByUserId
                                ? ` by ${ownerLabel(r.verifiedByUserId, verifierNames)}`
                                : ""
                            }`
                          : "Not verified"}
                      </td>
                      <td className="py-2 pr-4">
                        <VerifyArchiveButton
                          recordId={r.id}
                          verified={Boolean(r.verifiedAt)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminPaperPage>
  );
}

export default async function ProjectWrapArchivePageScoped(
  ...args: Parameters<typeof ProjectWrapArchivePage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapArchivePage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
