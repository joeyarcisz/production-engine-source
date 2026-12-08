import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import TalentCallSheetDetailClient from "./TalentCallSheetDetailClient";

export const metadata = { title: "Talent call sheet · Production Engine" };

async function TalentCallSheetDetailPage({
  params,
}: {
  params: Promise<{ id: string; talentCallSheetId: string }>;
}) {
  const { id: projectIdParam, talentCallSheetId } = await params;

// PE seam: findFirst so the tenant-scope Prisma extension applies.
  const callSheet = await prisma.talentCallSheet.findFirst({
    where: { id: talentCallSheetId },
    select: { projectId: true },
  });

  if (!callSheet) notFound();

  // Canonicalize: a talent call sheet reached under the wrong project segment
  // bounces to its real project so the shell header always matches the data.
  if (callSheet.projectId !== projectIdParam) {
    redirect(`/app/production/projects/${callSheet.projectId}/talent-callsheets/${talentCallSheetId}`);
  }

  // PE seam: shoot dates format in the workspace timezone (TenantConfig.ianaTimezone),
  // not the donor's pinned Central. Defaults to UTC when unset.
  const config = await prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } });

  // The client reads talentCallSheetId from useParams and fetches its own data.
  // ProjectShell comes from the projects/[id] layout above this route.
  return <TalentCallSheetDetailClient workspaceTimeZone={config?.ianaTimezone ?? "UTC"} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function TalentCallSheetDetailPageScoped(...args: Parameters<typeof TalentCallSheetDetailPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => TalentCallSheetDetailPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
