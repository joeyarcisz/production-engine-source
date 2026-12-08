import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import Link from "next/link";
import COIRequestForm from "@/components/admin/COIRequestForm";
import COIRecordForm from "@/components/admin/COIRecordForm";
import COIRecordActions from "@/components/admin/COIRecordActions";
import COIRequestActions from "@/components/admin/COIRequestActions";
import COIStatusChip from "@/components/admin/COIStatusChip";
import { coiTriggerLabel } from "@/lib/pre-pro/coi-triggers";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Project COIs · Production Engine" };

/**
 * Project-scoped COI surface: the write half of the insurance lane.
 *
 * `/app/pre-pro/coi` stays the cross-project read-only roll-up, matching the
 * permits split (`/app/pre-pro/permits` reads, this project route writes).
 *
 * Dates render as `toISOString().slice(0, 10)` because the forms send date-only
 * input as UTC midnight, so the slice round-trips the exact day the producer
 * typed.
 */

type NamedInsured = { name: string; kind: string };

function readNamedInsureds(value: unknown): NamedInsured[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { name, kind } = entry as Record<string, unknown>;
    if (typeof name !== "string" || typeof kind !== "string") return [];
    return [{ name, kind }];
  });
}

const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

async function ProjectCOIPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, deletedAt: true },
  });
  if (!project) notFound();
  const closed = isWrapReadOnly(project);

  const requests = await prisma.insuranceRequest.findMany({
    where: { projectId: id },
    include: {
      records: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  // COIRecord.insuranceRequestId is nullable, so a certificate can exist with no
  // request behind it. Those rows belong to the project, not to any request, and
  // they are listed on their own so nothing that exists is invisible here.
  const standaloneRecords = await prisma.cOIRecord.findMany({
    where: { projectId: id, insuranceRequestId: null },
    orderBy: { createdAt: "desc" },
  });

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Pre-Pro: COIs
        </h1>
        <p className="text-xs text-muted mt-1">
          Insurance requests and the certificates received against them for{" "}
          {project.name}.{" "}
          <Link
            href={`/app/pre-pro/coi?projectId=${id}`}
            className="text-chrome hover:text-steel underline"
          >
            Every job at once
          </Link>
        </p>
      </header>

      {!closed && (
        <section className="mb-8">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Request a COI
          </h2>
          <COIRequestForm projectId={id} />
        </section>
      )}

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Requests ({requests.length})
        </h2>

        {requests.length === 0 ? (
          <EmptyState
            title="No insurance requests on this project."
            detail="A certificate of insurance is what a location, a rental house, or a city permit office asks for before they will let you shoot. Request a COI above logs who needs one and why, and the certificate you get back is recorded against that request so the proof sits with the job."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {requests.map((req) => (
              <div
                key={req.id}
                className="border border-card-border rounded-md bg-card p-4 flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-[family-name:var(--font-heading)] text-steel text-sm uppercase tracking-widest">
                      {req.description}
                    </h3>
                    <p className="text-xs text-muted mt-0.5">
                      {coiTriggerLabel(req.triggerKind)} · requested{" "}
                      {day(req.requestedAt)}
                    </p>
                    {req.notes && (
                      <p className="text-xs text-muted mt-1 whitespace-pre-line">{req.notes}</p>
                    )}
                  </div>
                  <COIRequestActions
                    requestId={req.id}
                    triggerKind={req.triggerKind}
                    description={req.description}
                    notes={req.notes}
                    recordCount={req.records.length}
                  />
                </div>

                {req.records.length > 0 && (
                  <div className="flex flex-col gap-3">
                    {req.records.map((record) => {
                      const insureds = readNamedInsureds(record.namedInsureds);
                      return (
                        <div
                          key={record.id}
                          className="border border-card-border rounded p-3 flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs flex-1">
                              <div>
                                <dt className="text-chrome uppercase tracking-widest">Received</dt>
                                <dd className="text-steel mt-0.5">
                                  {day(record.certificateReceivedAt) ?? "Not recorded"}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-chrome uppercase tracking-widest">Expires</dt>
                                <dd className="text-steel mt-0.5">
                                  {day(record.expiresAt) ?? "Not recorded"}
                                </dd>
                              </div>
                              {record.endorsementReceivedAt && (
                                <div>
                                  <dt className="text-chrome uppercase tracking-widest">
                                    Endorsed
                                  </dt>
                                  <dd className="text-steel mt-0.5">
                                    {day(record.endorsementReceivedAt)}
                                  </dd>
                                </div>
                              )}
                            </dl>
                            <COIStatusChip status={record.status} />
                          </div>

                          {insureds.length > 0 && (
                            <p className="text-xs text-muted">
                              Named:{" "}
                              {insureds
                                .map((entry) => `${entry.name} (${entry.kind})`)
                                .join(", ")}
                            </p>
                          )}
                          {record.notes && (
                            <p className="text-xs text-muted whitespace-pre-line">
                              {record.notes}
                            </p>
                          )}

                          <COIRecordActions recordId={record.id} status={record.status} />
                        </div>
                      );
                    })}
                  </div>
                )}

                {closed ? null : req.records.length === 0 ? (
                  <div>
                    <h4 className="text-[10px] uppercase tracking-widest text-muted mb-2">
                      Record certificate
                    </h4>
                    <COIRecordForm insuranceRequestId={req.id} />
                  </div>
                ) : (
                  <details>
                    <summary className="text-[10px] uppercase tracking-widest text-chrome hover:text-steel cursor-pointer">
                      Record another certificate
                    </summary>
                    <div className="mt-3">
                      <COIRecordForm
                        insuranceRequestId={req.id}
                        submitLabel="Record certificate"
                      />
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {standaloneRecords.length > 0 && (
        <section>
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Certificates with no request ({standaloneRecords.length})
          </h2>
          <p className="text-xs text-muted mb-3">
            Certificates filed against this project directly. There is no
            insurance request behind them.
          </p>
          <div className="flex flex-col gap-3">
            {standaloneRecords.map((record) => {
              const insureds = readNamedInsureds(record.namedInsureds);
              return (
                <div
                  key={record.id}
                  className="border border-card-border rounded-md bg-card p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-[family-name:var(--font-heading)] text-steel text-sm uppercase tracking-widest">
                        {record.holderName}
                      </h3>
                      <p className="text-xs text-muted mt-0.5">
                        Received {day(record.certificateReceivedAt) ?? "not recorded"} ·
                        expires {day(record.expiresAt) ?? "not recorded"}
                      </p>
                    </div>
                    <COIStatusChip status={record.status} />
                  </div>
                  {insureds.length > 0 && (
                    <p className="text-xs text-muted">
                      Named:{" "}
                      {insureds.map((entry) => `${entry.name} (${entry.kind})`).join(", ")}
                    </p>
                  )}
                  {record.notes && (
                    <p className="text-xs text-muted whitespace-pre-line">{record.notes}</p>
                  )}
                  <COIRecordActions recordId={record.id} status={record.status} />
                </div>
              );
            })}
          </div>
        </section>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof ProjectCOIPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectCOIPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
