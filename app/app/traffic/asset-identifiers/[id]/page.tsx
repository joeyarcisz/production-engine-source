import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";
import {
  ASSET_IDENTIFIER_KIND_LABELS,
  type AssetIdentifierKind,
} from "@/components/admin/traffic/AssetIdentifierForm";

export const metadata = { title: "Spot code · Production Engine" };

export const dynamic = "force-dynamic";

function isoDay(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

export default async function AssetIdentifierDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const identifier = await prisma.assetIdentifier.findFirst({
      where: { id },
      include: {
        deliverable: {
          select: {
            id: true,
            title: true,
            projectId: true,
            project: { select: { id: true, name: true } },
          },
        },
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session", so
    // a bare null here would make a missing identifier indistinguishable from a
    // signed-out caller and bounce a valid producer to /sign-in. Absence gets
    // its own shape. See app/app/vendors/[id]/page.tsx.
    if (!identifier) return { identifier: null } as const;
    return { identifier };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace: findFirst carries the tenant filter,
  // so both answer nothing, and the caller cannot tell them apart.
  if (!scoped.identifier) notFound();
  const { identifier } = scoped;
  const backHref = `/app/production/projects/${identifier.deliverable.project.id}/traffic/versions/${identifier.deliverable.id}`;

  const kindLabel =
    ASSET_IDENTIFIER_KIND_LABELS[identifier.kind as AssetIdentifierKind] ??
    identifier.kind;

  return (
    <TrafficDetailShell
      kicker="Spot code"
      title={identifier.value}
      subtitle={`${kindLabel} on ${identifier.deliverable.title}`}
      backHref={backHref}
      backLabel="Back to deliverable"
      facts={[
        { label: "Project", value: identifier.deliverable.project.name },
        { label: "Deliverable", value: identifier.deliverable.title },
        { label: "Kind", value: kindLabel },
        {
          label: "Issued",
          value: identifier.issuedAt
            ? isoDay(identifier.issuedAt)
            : "Not recorded",
        },
      ]}
    >
      <TrafficRecordActions
        endpoint={`/api/traffic/asset-identifiers/${identifier.id}`}
        backHref={backHref}
        resourceLabel="spot code"
        editable
        fields={[
          {
            name: "kind",
            label: "Kind",
            type: "text",
            value: identifier.kind,
            required: true,
            placeholder: "Ad-ID, ISCI, House number",
          },
          {
            name: "value",
            label: "Value",
            type: "text",
            value: identifier.value,
            required: true,
          },
          {
            name: "issuedAt",
            label: "Issued",
            type: "date",
            value: isoDay(identifier.issuedAt),
          },
          {
            name: "notes",
            label: "Notes",
            type: "textarea",
            value: identifier.notes ?? "",
          },
        ]}
        deleteConsequence={`Removes the ${kindLabel} spot code ${identifier.value} from ${identifier.deliverable.title}. Nothing else in the product reads it, so nothing else changes.`}
      />
    </TrafficDetailShell>
  );
}
