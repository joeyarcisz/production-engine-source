import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { legalCopyDeleteBlock } from "@/lib/traffic-guards";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";

export const metadata = { title: "Legal supers · Production Engine" };

export const dynamic = "force-dynamic";

export default async function LegalCopyDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const legalCopy = await prisma.legalCopyVariant.findFirst({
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
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session", so
    // a bare null here would make a missing row indistinguishable from a
    // signed-out caller and bounce a valid producer to /sign-in. Absence gets
    // its own shape. See app/app/vendors/[id]/page.tsx.
    if (!legalCopy) return { legalCopy: null } as const;
    const otherApprovedOnVersion = await prisma.legalCopyVariant.count({
      where: {
        versionVariantId: legalCopy.versionVariantId,
        id: { not: id },
        approvedAt: { not: null },
      },
    });
    return { legalCopy, otherApprovedOnVersion };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace. findFirst answers nothing for both.
  if (!scoped.legalCopy) notFound();
  const { legalCopy, otherApprovedOnVersion } = scoped;
  const version = legalCopy.versionVariant;
  const backHref = `/app/production/projects/${version.project.id}/traffic/versions/${version.deliverable.id}`;

  // The same rule the DELETE handler will apply, so the page can state the
  // blocker up front instead of offering a button that fails.
  const block = legalCopyDeleteBlock({
    approved: legalCopy.approvedAt !== null,
    versionStatus: version.status,
    otherApprovedOnVersion,
    versionLabel: version.label,
  });

  return (
    <TrafficDetailShell
      kicker="Legal supers"
      title={legalCopy.label}
      subtitle={`On ${version.label}`}
      backHref={backHref}
      backLabel="Back to deliverable"
      facts={[
        { label: "Project", value: version.project.name },
        { label: "Deliverable", value: version.deliverable.title },
        { label: "Version status", value: VERSION_STATUS_LABELS[version.status] },
        {
          label: "Approval",
          value: legalCopy.approvedAt
            ? `Approved ${legalCopy.approvedAt.toISOString().slice(0, 10)}`
            : "Not approved",
        },
      ]}
    >
      <TrafficRecordActions
        endpoint={`/api/traffic/legal-copy/${legalCopy.id}`}
        backHref={backHref}
        resourceLabel="legal supers"
        editable
        fields={[
          {
            name: "label",
            label: "Label",
            type: "text",
            value: legalCopy.label,
            required: true,
          },
          {
            name: "bodyText",
            label: "Body text",
            type: "textarea",
            value: legalCopy.bodyText,
            required: true,
            help: legalCopy.approvedAt
              ? "Changing approved text withdraws the approval. Tick the box below to approve the new wording in the same save."
              : undefined,
          },
          {
            name: "substantiationUrl",
            label: "Claim backup link",
            type: "url",
            value: legalCopy.substantiationUrl ?? "",
          },
          {
            name: "approved",
            label: "Approved for release",
            type: "toggle",
            value: "",
            checked: legalCopy.approvedAt !== null,
            help: "Release readiness treats a version with legal supers and no approval as blocked, so a version cannot leave QC passed until one is ticked.",
          },
        ]}
        deleteConsequence={`Removes the legal supers "${legalCopy.label}" from ${version.label}.${
          legalCopy.approvedAt
            ? " This copy is approved, and release readiness reads that approval."
            : ""
        }`}
        deleteBlockedReason={block.reason}
      />
    </TrafficDetailShell>
  );
}
