/** Loads the saved treatment and project source material within tenant scope. */
import { notFound } from "next/navigation";
import { getReadableProject } from "@/lib/project-utils";
import { prisma } from "@/lib/prisma";
import { serializeTreatment } from "@/lib/treatment-versions";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { getTenant } from "@/lib/tenant-context";
import { isWrapReadOnly } from "@/lib/wrap-access";
import TreatmentBuilderClient, {
  type TreatmentVersionRow,
  type TreatmentWithSlides,
} from "./TreatmentBuilderClient";

export const metadata = { title: "Treatment · Production Engine" };

async function TreatmentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getReadableProject(id, {
    where: { id },
    // PE seam: donor Project.title is Project.name (module 3).
    select: {
      id: true,
      name: true,
      clientName: true,
      description: true,
      deliverableNotes: true,
      notes: true,
      deletedAt: true,
    },
  });
  if (!project) notFound();

  const active = await prisma.treatment.findFirst({
    where: {
      projectId: id,
      supersededByTreatmentId: null,
      status: { not: "SUPERSEDED" },
    },
    include: { slides: { orderBy: { sortOrder: "asc" } }, files: { orderBy: { createdAt: "asc" } } },
    orderBy: { version: "desc" },
  });

  const versions = await prisma.treatment.findMany({
    where: { projectId: id },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      title: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      createdBy: true,
      // Attached files per version. Legacy (pre-slide-builder) treatments
      // stored their whole content as an uploaded PDF here, so without this
      // the Versions panel had no way to open an older version's actual
      // document. Surfaced as open links in VersionsPanel.
      files: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fileName: true,
          fileUrl: true,
          fileType: true,
          fileSize: true,
        },
      },
    },
  });

  const initialTreatment: TreatmentWithSlides | null = active
    ? serializeTreatment(active) as TreatmentWithSlides
    : null;

  const initialVersions: TreatmentVersionRow[] = versions.map((v) => ({
    id: v.id,
    version: v.version,
    title: v.title,
    status: v.status,
    createdBy: v.createdBy,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
    files: v.files.map((f) => ({
      id: f.id,
      fileName: f.fileName,
      fileUrl: f.fileUrl,
      fileType: f.fileType,
      fileSize: f.fileSize,
    })),
  }));

  // The preview pane below is the same TreatmentDeck the client opens, so it
  // has to be handed the same logo. A preview that differs from the sent copy
  // is how a producer finds out what the client actually got.
  const brand = await getWorkspaceBrand();
  const viewer = getTenant();

  return (
    <TreatmentBuilderClient
      key={`${viewer?.tenantId}:${viewer?.userId}:${project.id}`}
      tenantId={viewer?.tenantId}
      userId={viewer?.userId}
      projectId={project.id}
      projectTitle={project.name}
      projectClientName={project.clientName}
      projectBrief={[
        project.description ? `Brief\n${project.description}` : null,
        project.deliverableNotes ? `Deliverables\n${project.deliverableNotes}` : null,
        project.notes ? `Project notes\n${project.notes}` : null,
      ].filter(Boolean).join("\n\n")}
      initialTreatment={initialTreatment}
      initialVersions={initialVersions}
      cornerLogoUrl={brand.logoUrl}
      projectClosed={isWrapReadOnly(project)}
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function TreatmentPageScoped(
  ...args: Parameters<typeof TreatmentPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => TreatmentPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
