import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { packageDeleteBlock } from "@/lib/traffic-guards";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";
import PackageFileLinks from "@/components/admin/traffic/PackageFileLinks";
import { EmptyState } from "@/components/app/EmptyState";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";
import {
  CONFIRMATION_SOURCE_LABELS,
  type ConfirmationSource,
} from "@/components/admin/traffic/DeliveryReceiptForm";

export const metadata = { title: "Delivery package · Production Engine" };

export const dynamic = "force-dynamic";

function isoDay(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

export default async function TrafficPackageDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const pkg = await prisma.trafficPackage.findFirst({
      where: { id },
      include: {
        versionVariant: {
          select: {
            id: true,
            label: true,
            status: true,
            deliverable: { select: { id: true, title: true } },
            project: { select: { id: true, name: true } },
          },
        },
        deliveryReceipts: { orderBy: { deliveredAt: "desc" } },
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session", so
    // a bare null here would make a missing package indistinguishable from a
    // signed-out caller and bounce a valid producer to /sign-in. Absence gets
    // its own shape. See app/app/vendors/[id]/page.tsx.
    if (!pkg) return { pkg: null } as const;
    return { pkg };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace. findFirst answers nothing for both.
  if (!scoped.pkg) notFound();
  const { pkg } = scoped;
  const version = pkg.versionVariant;
  const backHref = `/app/production/projects/${version.project.id}/traffic/versions/${version.deliverable.id}`;
  const receiptCount = pkg.deliveryReceipts.length;

  // The same rule the DELETE handler will apply, and the same rule that freezes
  // the destination field below.
  const block = packageDeleteBlock({
    receiptCount,
    destination: pkg.destination,
  });

  return (
    <TrafficDetailShell
      kicker="Delivery package"
      title={pkg.destination}
      subtitle={`On ${version.label}`}
      backHref={backHref}
      backLabel="Back to deliverable"
      facts={[
        { label: "Project", value: version.project.name },
        { label: "Deliverable", value: version.deliverable.title },
        { label: "Version status", value: VERSION_STATUS_LABELS[version.status] },
        {
          label: "File ready",
          value: pkg.packagedAt ? isoDay(pkg.packagedAt) : "No file yet",
        },
      ]}
    >
      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel mb-2">
          Files
        </h2>
        {pkg.specUrl || pkg.fileUrl || pkg.fileName ? (
          <PackageFileLinks
            specUrl={pkg.specUrl}
            fileName={pkg.fileName}
            fileUrl={pkg.fileUrl}
          />
        ) : (
          <p className="text-xs text-muted">
            No spec or delivery file on this package. Add them below: the spec
            is what this destination requires, the file is what actually goes
            out. Both become links here and on the deliverable, so nobody has
            to open Edit to find the master on delivery day.
          </p>
        )}
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel mb-2">
          Delivery confirmations ({receiptCount})
        </h2>
        {receiptCount === 0 ? (
          <EmptyState
            title="Nothing has been delivered from this package yet."
            detail="A delivery confirmation is written when the package actually goes out: the confirmation source, the token the recipient gave back, and the date. Nothing is recorded from this page. Log the delivery on the project's Post page and the confirmation appears here, and the destination above freezes so the two cannot disagree."
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {pkg.deliveryReceipts.map((receipt) => (
              <li
                key={receipt.id}
                className="border border-card-border rounded p-3 text-sm"
              >
                <Link
                  href={`/app/traffic/receipts/${receipt.id}`}
                  className="text-steel hover:underline"
                >
                  {CONFIRMATION_SOURCE_LABELS[
                    receipt.confirmationSource as ConfirmationSource
                  ] ?? receipt.confirmationSource}
                  : {receipt.confirmationToken}
                </Link>
                <span className="ml-2 text-[10px] uppercase tracking-widest text-muted">
                  {receipt.deliveredAt.toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <TrafficRecordActions
        endpoint={`/api/traffic/packages/${pkg.id}`}
        backHref={backHref}
        resourceLabel="package"
        editable
        fields={[
          {
            name: "destination",
            label: "Destination",
            type: "text",
            value: pkg.destination,
            required: true,
            // A receipt keeps its own copy of the destination, written at
            // delivery. Renaming the package afterwards would leave the two
            // disagreeing, and the receipt is the one with the token.
            lockedReason:
              receiptCount > 0
                ? `Locked: ${receiptCount} delivery confirmation${receiptCount === 1 ? "" : "s"} record this package as ${pkg.destination}. Open a new package for a different destination.`
                : undefined,
          },
          {
            name: "specUrl",
            label: "Spec URL",
            type: "url",
            value: pkg.specUrl ?? "",
          },
          {
            name: "fileName",
            label: "File name",
            type: "text",
            value: pkg.fileName ?? "",
          },
          {
            name: "fileUrl",
            label: "File URL",
            type: "url",
            value: pkg.fileUrl ?? "",
          },
          {
            name: "packagedAt",
            label: "File ready",
            type: "date",
            value: isoDay(pkg.packagedAt),
          },
          {
            name: "notes",
            label: "Notes",
            type: "textarea",
            value: pkg.notes ?? "",
          },
        ]}
        deleteConsequence={`Removes the ${pkg.destination} package from ${version.label}. Nothing has been delivered from it, so no delivery record is affected.`}
        deleteBlockedReason={block.reason}
      />
    </TrafficDetailShell>
  );
}
