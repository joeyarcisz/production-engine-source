import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";
import {
  KIND_LABELS,
  type LocalizationKind,
} from "@/components/admin/traffic/LocalizationForm";

export const metadata = { title: "Language version · Production Engine" };

export const dynamic = "force-dynamic";

export default async function LocalizationDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const localization = await prisma.localizationVariant.findFirst({
      where: { id },
      include: {
        versionVariant: {
          select: {
            id: true,
            label: true,
            status: true,
            deliverableId: true,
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
    if (!localization) return { localization: null } as const;
    return { localization };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace. findFirst answers nothing for both.
  if (!scoped.localization) notFound();
  const { localization } = scoped;
  const version = localization.versionVariant;
  const backHref = `/app/production/projects/${version.project.id}/traffic/versions/${version.deliverable.id}`;

  const kindLabel =
    KIND_LABELS[localization.kind as LocalizationKind] ?? localization.kind;

  return (
    <TrafficDetailShell
      kicker="Language version"
      title={`${localization.language} ${kindLabel}`}
      subtitle={`On ${version.label}`}
      backHref={backHref}
      backLabel="Back to deliverable"
      facts={[
        { label: "Project", value: version.project.name },
        { label: "Deliverable", value: version.deliverable.title },
        { label: "Version", value: version.label },
        { label: "Version status", value: VERSION_STATUS_LABELS[version.status] },
      ]}
    >
      <TrafficRecordActions
        endpoint={`/api/traffic/localizations/${localization.id}`}
        backHref={backHref}
        resourceLabel="language version"
        editable
        fields={[
          {
            name: "language",
            label: "Language",
            type: "text",
            value: localization.language,
            required: true,
            placeholder: "es-MX",
          },
          {
            name: "kind",
            label: "Kind",
            type: "text",
            value: localization.kind,
            required: true,
            placeholder: "subtitle, dub, voiceover, caption",
          },
          {
            name: "fileUrl",
            label: "File URL",
            type: "url",
            value: localization.fileUrl ?? "",
          },
          {
            name: "notes",
            label: "Notes",
            type: "textarea",
            value: localization.notes ?? "",
          },
        ]}
        deleteConsequence={`Removes the ${localization.language} ${kindLabel} from ${version.label}. Nothing else reads this row, so the version status and release readiness are unaffected.`}
      />
    </TrafficDetailShell>
  );
}
