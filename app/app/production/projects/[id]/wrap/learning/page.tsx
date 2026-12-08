import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import LearningCaptureForm from "@/components/admin/wrap/LearningCaptureForm";
import ExportLearningButton from "@/components/admin/wrap/ExportLearningButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Lessons learned · Production Engine" };

async function ProjectWrapLearningPage({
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

  const capture = await prisma.learningCapture.findFirst({
    where: { projectId: id },
    include: {
    },
  });

  const hasContent = Boolean(
    capture &&
      (capture.whatWorked ||
        capture.whatFailed ||
        capture.hiddenMultiplier ||
        capture.pricingAssumptionWrong ||
        capture.whatChangesNextTime),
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
          Lessons learned
        </h1>
        {/*
          This said "Export feeds the bid-intel KB." It does not. Export writes
          one company Library document and stamps bidIntelExportedAt; the
          export route says so in as many words, and the Ingested badge was
          removed for the same reason. Nothing embeds these captures and the
          estimator never reads them back, so a producer who wrote down a
          pricing assumption that turned out wrong was told it would inform the
          next bid, and it did not. Saying where the writing actually lands is
          also the more useful sentence: the Library is somewhere they can go
          and read it.
        */}
        <p className="text-xs text-muted mt-1">
          Capture once per project. Export saves it to your company Library so
          the next producer can read it.
        </p>
      </header>

      <section className="mb-8">
        <LearningCaptureForm
          projectId={project.id}
          initial={
            capture
              ? {
                  whatWorked: capture.whatWorked,
                  whatFailed: capture.whatFailed,
                  hiddenMultiplier: capture.hiddenMultiplier,
                  pricingAssumptionWrong: capture.pricingAssumptionWrong,
                  whatChangesNextTime: capture.whatChangesNextTime,
                }
              : undefined
          }
        />
      </section>

      {capture && (
        <section className="mb-8">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Export to Library
          </h2>
          <div className="border border-card-border rounded-md p-4 bg-card flex flex-col gap-3">
            <p className="text-xs text-muted max-w-2xl">
              Saves this production learning as a tenant-scoped company Library
              document. Re-exporting updates the existing document.
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <ExportLearningButton
                projectId={project.id}
                disabled={!hasContent}
              />
              {!hasContent && (
                <p className="text-xs text-muted">
                  Fill at least one field before exporting.
                </p>
              )}
              {capture.bidIntelExportedAt && (
                <p className="text-xs text-chrome">
                  Last exported{" "}
                  {capture.bidIntelExportedAt.toISOString().slice(0, 16).replace(
                    "T",
                    " ",
                  )}
                </p>
              )}
              {/*
                No "Ingested" badge. It read as a second, larger thing having
                happened: the learnings joining a retrieval index the estimator
                consults. Export writes a Library document and nothing else, so
                the line above is the whole truth. Rows stamped by the earlier
                route still carry bidIntelIngestedAt; nothing renders it.
              */}
            </div>
          </div>
        </section>
      )}
    </AdminPaperPage>
  );
}

export default async function ProjectWrapLearningPageScoped(
  ...args: Parameters<typeof ProjectWrapLearningPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapLearningPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
