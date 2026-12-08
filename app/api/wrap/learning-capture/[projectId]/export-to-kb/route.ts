import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { sanitizeCompanyDocumentHtml } from "@/lib/company-documents";
import {
  learningLibraryHtml,
  learningLibrarySlug,
  learningLibraryTitle,
} from "@/lib/learning-library-export";

async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;

  try {
    const capture = await prisma.learningCapture.findFirst({
      where: { projectId },
      include: { project: { select: { id: true, name: true } } },
    });
    if (!capture) {
      return NextResponse.json(
        { error: "No learning capture for this project" },
        { status: 404 },
      );
    }

    const hasContent = Boolean(
      capture.whatWorked ||
        capture.whatFailed ||
        capture.hiddenMultiplier ||
        capture.pricingAssumptionWrong ||
        capture.whatChangesNextTime,
    );
    if (!hasContent) {
      return NextResponse.json(
        { error: "No content to export" },
        { status: 400 },
      );
    }

    const slug = learningLibrarySlug(projectId);
    const title = learningLibraryTitle(capture.project.name);
    const html = sanitizeCompanyDocumentHtml(
      learningLibraryHtml({
        projectId,
        projectName: capture.project.name,
        whatWorked: capture.whatWorked,
        whatFailed: capture.whatFailed,
        hiddenMultiplier: capture.hiddenMultiplier,
        pricingAssumptionWrong: capture.pricingAssumptionWrong,
        whatChangesNextTime: capture.whatChangesNextTime,
      }),
    );
    const existing = await prisma.companyDocument.findFirst({
      where: { slug, deletedAt: null },
      select: { id: true },
    });
    const document = existing
      ? await prisma.companyDocument.update({
          where: { id: existing.id },
          data: {
            title,
            category: "General",
            description: `Production learnings captured from ${capture.project.name}.`,
            html,
          },
          select: { id: true, title: true },
        })
      : await prisma.companyDocument.create({
          data: {
            tenantId: auth.tenantId,
            slug,
            title,
            category: "General",
            description: `Production learnings captured from ${capture.project.name}.`,
            html,
          },
          select: { id: true, title: true },
        });

    // Only the export is recorded. `bidIntelIngestedAt` means the capture was
    // embedded into a bid-intel retrieval index the estimator reads, and this
    // route does not do that: PE has no `bid_intel_chunks` table, and both
    // scope-context builders deliberately return "" rather than query the
    // donor's historical store from tenant generation. Stamping both columns
    // from the same clock told the producer their wrap learnings were feeding
    // the estimator when all that happened was an HTML page in the Library.
    // The column stays for the day ingestion is real.
    const exportedAt = new Date();
    await prisma.learningCapture.update({
      where: { tenantId_projectId: { tenantId: auth.tenantId, projectId } },
      data: { bidIntelExportedAt: exportedAt },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Exported project learnings to the company library",
        projectId,
        metadata: {
          action: "export_learning_capture_to_library",
          companyDocumentId: document.id,
        },
      });
    } catch (activityError) {
      logError(
        {
          route:
            "POST /api/wrap/learning-capture/[projectId]/export-to-kb (activity)",
        },
        activityError,
      );
    }

    return NextResponse.json({
      documentId: document.id,
      documentName: document.title,
      libraryUrl: `/app/library/${document.id}`,
      exportedAt: exportedAt.toISOString(),
    });
  } catch (error) {
    logError(
      { route: "POST /api/wrap/learning-capture/[projectId]/export-to-kb" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
