import { formatAdminDateIso } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import Link from "next/link";
import VersionMatrixGrid from "@/components/admin/traffic/VersionMatrixGrid";
import VersionStatusChip from "@/components/admin/traffic/VersionStatusChip";
import DeliveryLaneBadge from "@/components/admin/traffic/DeliveryLaneBadge";
import QCResultChip from "@/components/admin/traffic/QCResultChip";
import RoundKindChip from "@/components/admin/traffic/RoundKindChip";
import ReleaseReadinessPanel from "@/components/admin/traffic/ReleaseReadinessPanel";
import RightsStatusGrid from "@/components/admin/traffic/RightsStatusGrid";
import VersionVariantForm from "@/components/admin/traffic/VersionVariantForm";
import LegalCopyForm from "@/components/admin/traffic/LegalCopyForm";
import QCPassForm from "@/components/admin/traffic/QCPassForm";
import PackageFileLinks from "@/components/admin/traffic/PackageFileLinks";
import QCPassActions from "@/components/admin/traffic/QCPassActions";
import LocalizationForm, {
  KIND_LABELS as LOCALIZATION_KIND_LABELS,
  type LocalizationKind,
} from "@/components/admin/traffic/LocalizationForm";
import TrafficPackageForm from "@/components/admin/traffic/TrafficPackageForm";
import DeliveryReceiptForm, {
  CONFIRMATION_SOURCE_LABELS,
  type ConfirmationSource,
} from "@/components/admin/traffic/DeliveryReceiptForm";
import RightsWindowForm from "@/components/admin/traffic/RightsWindowForm";
import AssetIdentifierForm, {
  ASSET_IDENTIFIER_KIND_LABELS,
  type AssetIdentifierKind,
} from "@/components/admin/traffic/AssetIdentifierForm";
import AdvanceVersionButton from "@/components/admin/traffic/AdvanceVersionButton";
import { computeReleaseReadiness } from "@/lib/release-readiness";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Deliverable versions · Production Engine" };

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

async function Page({
  params,
}: {
  params: Promise<{ id: string; deliverableId: string }>;
}) {
  const { id, deliverableId } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();

  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId },
    include: {
      versionVariants: {
        include: {
          qcPasses: { orderBy: { createdAt: "desc" } },
          legalCopies: { orderBy: { createdAt: "desc" } },
          localizations: { orderBy: { createdAt: "desc" } },
          trafficPackages: {
            include: {
              deliveryReceipts: { orderBy: { deliveredAt: "desc" } },
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: [
          { runtimeSeconds: "asc" },
          { aspectRatio: "asc" },
          { language: "asc" },
        ],
      },
      rightsWindows: { orderBy: { endsAt: "asc" } },
      assetIdentifiers: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!deliverable) notFound();
  if (deliverable.projectId !== id) notFound();

  const projectSlug = slugifyTitle(project.name);

  // Names behind the raw user ids this page used to print straight into the
  // "Approved by" and receipt lines, the same lookup the project rights page
  // uses for acknowledgedByUserId. A miss (deleted account) drops the clause
  // rather than falling back to the id.
  const rawUserIds = [
    ...deliverable.versionVariants.flatMap((v) =>
      v.legalCopies.map((lc) => lc.approvedByUserId),
    ),
    ...deliverable.versionVariants.flatMap((v) =>
      v.trafficPackages.flatMap((p) =>
        p.deliveryReceipts.map((r) => r.deliveredByUserId),
      ),
    ),
  ].filter((userId): userId is string => Boolean(userId));
  const userNames = new Map(
    rawUserIds.length === 0
      ? []
      : (
          await prisma.authUser.findMany({
            where: { id: { in: [...new Set(rawUserIds)] } },
            select: { id: true, name: true },
          })
        )
          .filter((user): user is { id: string; name: string } =>
            Boolean(user.name),
          )
          .map((user) => [user.id, user.name] as const),
  );

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            {deliverable.title}
          </h1>
          <p className="text-xs text-muted mt-1">
            {deliverable.versionVariants.length} version
            {deliverable.versionVariants.length === 1 ? "" : "s"} on this
            deliverable.
          </p>
        </div>
        <Link
          href={`/app/production/projects/${project.id}/traffic`}
          className="text-xs uppercase tracking-widest text-muted hover:text-steel"
        >
          All deliverables
        </Link>
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Versions grid
        </h2>
        <VersionMatrixGrid deliverableId={deliverable.id} />
      </section>

      {!isWrapReadOnly(project) && (
        <section className="mb-8">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Add version
          </h2>
          <VersionVariantForm
            projectId={project.id}
            deliverableId={deliverable.id}
            projectSlug={projectSlug}
          />
        </section>
      )}

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Versions
        </h2>
        {deliverable.versionVariants.length === 0 ? (
          <EmptyState
            title="No versions of this deliverable yet."
            detail="A version is one cut of this asset: a label, a file name, a platform, and a status you advance as it moves. Everything below hangs off one, so QC passes, legal supers, language versions, packages, and delivery confirmations all wait on the first. Add version above starts it."
          />
        ) : (
          <div className="flex flex-col gap-6">
            {deliverable.versionVariants.map((v) => {
              const hasReceipt = v.trafficPackages.some(
                (p) => p.deliveryReceipts.length > 0,
              );
              const readiness = computeReleaseReadiness({
                version: v,
                qcPasses: v.qcPasses,
                legalCopies: v.legalCopies,
                trafficPackages: v.trafficPackages,
                hasDeliveryReceipt: hasReceipt,
              });
              return (
                <article
                  key={v.id}
                  className="border border-card-border rounded-md p-4 bg-card"
                >
                  <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                    <div className="flex items-center gap-3 flex-wrap">
                      <VersionStatusChip status={v.status} />
                      <h3 className="font-[family-name:var(--font-heading)] text-lg text-steel">
                        {v.label}
                      </h3>
                      <DeliveryLaneBadge lane={v.deliveryLane} />
                      <span className="text-xs text-chrome">
                        {v.runtimeSeconds}s {v.aspectRatio} {v.language}
                      </span>
                      <span className="text-xs text-muted">{v.versionTag}</span>
                    </div>
                    <AdvanceVersionButton
                      versionId={v.id}
                      currentStatus={v.status}
                    />
                  </div>

                  {v.fileName && (
                    <code className="block mt-1 text-xs text-chrome font-mono break-all mb-3">
                      {v.fileName}
                    </code>
                  )}

                  <div className="mb-4">
                    <ReleaseReadinessPanel readiness={readiness} />
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <h4 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
                        Legal supers ({v.legalCopies.length})
                      </h4>
                      {v.legalCopies.length === 0 ? (
                        <p className="text-xs text-muted">None yet.</p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {v.legalCopies.map((lc) => (
                            <li
                              key={lc.id}
                              className="border border-card-border rounded p-3 text-sm"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <Link
                                  href={`/app/traffic/legal-copy/${lc.id}`}
                                  className="text-steel hover:underline"
                                >
                                  {lc.label}
                                </Link>
                                {lc.approvedAt ? (
                                  <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                    Approved
                                    {lc.approvedByUserId &&
                                    userNames.get(lc.approvedByUserId)
                                      ? ` by ${userNames.get(lc.approvedByUserId)}`
                                      : ""}
                                  </span>
                                ) : (
                                  <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-card-border text-chrome">
                                    Pending
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-chrome whitespace-pre-wrap">
                                {lc.bodyText}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                      <details className="mt-2">
                        <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
                          Add legal supers
                        </summary>
                        <div className="mt-2">
                          <LegalCopyForm versionVariantId={v.id} />
                        </div>
                      </details>
                    </div>

                    <div className="flex flex-col gap-2">
                      <h4 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
                        QC passes ({v.qcPasses.length})
                      </h4>
                      {v.qcPasses.length === 0 ? (
                        <p className="text-xs text-muted">None yet.</p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {v.qcPasses.map((q) => (
                            <li
                              key={q.id}
                              className="border border-card-border rounded p-3 text-sm flex items-center justify-between gap-2 flex-wrap"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <RoundKindChip round={q.round} />
                                <QCResultChip result={q.result} />
                                <span className="text-xs text-chrome">
                                  {q.reviewerName ?? q.reviewerUserId ?? ""}
                                </span>
                              </div>
                              <span className="text-[10px] uppercase tracking-widest text-muted">
                                {q.createdAt.toISOString().slice(0, 10)}
                              </span>
                              <div className="w-full">
                                <QCPassActions
                                  passId={q.id}
                                  result={q.result}
                                  checklist={q.checklist}
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                      <details className="mt-2">
                        <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
                          Open QC pass
                        </summary>
                        <div className="mt-2">
                          <QCPassForm versionVariantId={v.id} />
                        </div>
                      </details>
                    </div>

                    <div className="flex flex-col gap-2">
                      <h4 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
                        Language versions ({v.localizations.length})
                      </h4>
                      {v.localizations.length === 0 ? (
                        <p className="text-xs text-muted">None yet.</p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {v.localizations.map((l) => (
                            <li
                              key={l.id}
                              className="border border-card-border rounded p-3 text-sm flex items-center justify-between gap-2"
                            >
                              <div className="flex flex-col">
                                <Link
                                  href={`/app/traffic/localizations/${l.id}`}
                                  className="text-steel hover:underline"
                                >
                                  {l.language}{" "}
                                  <span className="text-muted">
                                    (
                                    {LOCALIZATION_KIND_LABELS[
                                      l.kind as LocalizationKind
                                    ] ?? l.kind}
                                    )
                                  </span>
                                </Link>
                                {l.notes && (
                                  <p className="text-[10px] text-muted italic">
                                    {l.notes}
                                  </p>
                                )}
                              </div>
                              {l.fileUrl && (
                                <a
                                  href={l.fileUrl}
                                  className="text-[10px] uppercase tracking-widest text-muted hover:text-steel"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  File
                                </a>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <details className="mt-2">
                        <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
                          Add language version
                        </summary>
                        <div className="mt-2">
                          <LocalizationForm versionVariantId={v.id} />
                        </div>
                      </details>
                    </div>

                    <div className="flex flex-col gap-2">
                      <h4 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
                        Delivery packages ({v.trafficPackages.length})
                      </h4>
                      {v.trafficPackages.length === 0 ? (
                        <p className="text-xs text-muted">None yet.</p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {v.trafficPackages.map((p) => (
                            <li
                              key={p.id}
                              className="border border-card-border rounded p-3 text-sm flex flex-col gap-2"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <Link
                                  href={`/app/traffic/packages/${p.id}`}
                                  className="text-steel hover:underline"
                                >
                                  {p.destination}
                                </Link>
                                {p.packagedAt ? (
                                  <span className="text-[10px] uppercase tracking-widest text-muted">
                                    File ready{" "}
                                    {p.packagedAt.toISOString().slice(0, 10)}
                                  </span>
                                ) : (
                                  <span className="text-[10px] uppercase tracking-widest text-yellow-300">
                                    No file yet
                                  </span>
                                )}
                              </div>
                              <PackageFileLinks
                                specUrl={p.specUrl}
                                fileName={p.fileName}
                                fileUrl={p.fileUrl}
                              />
                              {p.deliveryReceipts.length === 0 ? (
                                <p className="text-xs text-muted">
                                  No receipts yet.
                                </p>
                              ) : (
                                <ul className="flex flex-col gap-1 pl-3 border-l border-card-border">
                                  {p.deliveryReceipts.map((r) => (
                                    <li
                                      key={r.id}
                                      className="text-xs text-chrome"
                                    >
                                      <Link
                                        href={`/app/traffic/receipts/${r.id}`}
                                        className="hover:underline"
                                      >
                                        <span className="text-steel">
                                          {CONFIRMATION_SOURCE_LABELS[
                                            r.confirmationSource as ConfirmationSource
                                          ] ?? r.confirmationSource}
                                        </span>
                                        : {r.confirmationToken}
                                      </Link>
                                      <span className="text-muted">
                                        {" "}
                                        ·{" "}
                                        {r.deliveredAt
                                          .toISOString()
                                          .slice(0, 10)}
                                        {r.deliveredByUserId &&
                                        userNames.get(r.deliveredByUserId)
                                          ? ` · ${userNames.get(r.deliveredByUserId)}`
                                          : ""}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <details>
                                <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
                                  Record delivery confirmation
                                </summary>
                                <div className="mt-2">
                                  <DeliveryReceiptForm
                                    trafficPackageId={p.id}
                                    destination={p.destination}
                                    parentVersionStatus={v.status}
                                  />
                                </div>
                              </details>
                            </li>
                          ))}
                        </ul>
                      )}
                      <details className="mt-2">
                        <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
                          Create delivery package
                        </summary>
                        <div className="mt-2">
                          <TrafficPackageForm versionVariantId={v.id} />
                        </div>
                      </details>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Rights
        </h2>
        <div className="mb-4">
          <RightsStatusGrid deliverableId={deliverable.id} />
        </div>
        <div className="mb-4">
          <h3 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel mb-2">
            Rights windows ({deliverable.rightsWindows.length})
          </h3>
          {deliverable.rightsWindows.length === 0 ? (
            <p className="text-xs text-muted">None yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {deliverable.rightsWindows.map((w) => (
                <li
                  key={w.id}
                  className="border border-card-border rounded p-3 text-sm"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Link
                      href={`/app/traffic/rights-windows/${w.id}`}
                      className="text-steel hover:underline"
                    >
                      {w.mediaScope} <span className="text-muted">·</span>{" "}
                      {w.territory}
                    </Link>
                    <p className="text-[10px] uppercase tracking-widest text-muted">
                      {formatAdminDateIso(w.startsAt)} to{" "}
                      {formatAdminDateIso(w.endsAt)}
                    </p>
                  </div>
                  {w.renewalTerms && (
                    <p className="text-xs text-chrome mt-1">{w.renewalTerms}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <details>
          <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
            Open rights window
          </summary>
          <div className="mt-2">
            <RightsWindowForm
              deliverableId={deliverable.id}
              projectId={project.id}
            />
          </div>
        </details>
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Spot codes
        </h2>
        {deliverable.assetIdentifiers.length === 0 ? (
          <EmptyState
            title="No spot codes on this deliverable."
            detail="A spot code is the code a broadcaster, an agency, or a rights body knows this asset by: an Ad-ID, an ISCI, a house number. Record each one against the deliverable under Add spot code below, so the code you are asked for at delivery time is on the record rather than in an email."
          />
        ) : (
          <ul className="flex flex-col gap-2 mb-4">
            {deliverable.assetIdentifiers.map((a) => (
              <li
                key={a.id}
                className="border border-card-border rounded p-3 text-sm flex items-center justify-between gap-2 flex-wrap"
              >
                <div>
                  <p className="text-[10px] uppercase tracking-widest text-muted">
                    {ASSET_IDENTIFIER_KIND_LABELS[a.kind as AssetIdentifierKind] ??
                      a.kind}
                  </p>
                  <Link
                    href={`/app/traffic/asset-identifiers/${a.id}`}
                    className="text-steel font-mono hover:underline"
                  >
                    {a.value}
                  </Link>
                  {a.notes && (
                    <p className="text-xs text-muted italic">{a.notes}</p>
                  )}
                </div>
                <span className="text-[10px] uppercase tracking-widest text-muted">
                  {a.createdAt.toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
            Add spot code
          </summary>
          <div className="mt-2">
            <AssetIdentifierForm deliverableId={deliverable.id} />
          </div>
        </details>
      </section>
    </AdminPaperPage>
  );
}
export default async function Scoped(...args: Parameters<typeof Page>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => Page(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
