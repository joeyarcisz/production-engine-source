import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatAdminDate } from "@/lib/dates";
import {
  deriveDealLifecycle,
  countChips,
  nextMoveFor,
  productionPhaseLabel,
  type DeriveBriefInput,
} from "@/lib/project-engine/lifecycle";
import { projectBookHref, projectCommandHref } from "@/lib/project-engine/project-href";
import {
  AdminPaperPage,
  AdminPaperHeader,
} from "@/components/admin/AdminPaper";
import ProjectDraftsTable, { type DraftRow } from "./ProjectDraftsTable";
import AddBidButton from "./AddBidButton";

export const metadata = { title: "Pipeline · Production Engine" };

function compactText(text: string | null | undefined, limit = 190) {
  if (!text) return "";
  const cleaned = text.replace(/\s+/g, " ").trim();
  const firstSentence = cleaned.match(/^(.+?[.!?])\s/)?.[1];
  const candidate =
    firstSentence && firstSentence.length <= limit ? firstSentence : cleaned;
  return candidate.length > limit
    ? `${candidate.slice(0, limit - 1).trim()}...`
    : candidate;
}

async function ProjectEngineLanding() {
  // Single query returns ALL pre-production deals. Every derived count below
  // comes from this one dataset, so the header, the chips, and the rendered
  // rows can never disagree. (Archived briefs stay hidden, matching prior
  // behavior; nothing that was visible before is dropped.)
  const briefs = await prisma.brief.findMany({
    where: { status: { not: "archived" } },
    orderBy: { updatedAt: "desc" },
    // Six scalar columns and four relations, which is everything the derivation
    // and the row builder below touch. It was an `include:`, so a brief's whole
    // intake payload came along for a table that draws its title and its client.
    select: {
      id: true,
      title: true,
      status: true,
      clientName: true,
      projectId: true,
      updatedAt: true,
      contact: { select: { name: true } },
      scopeSnapshots: {
        where: { supersededById: null },
        select: { id: true },
        take: 1,
      },
      project: {
        select: {
          id: true,
          name: true,
          phase: true,
          status: true,
          deletedAt: true,
        },
      },
      bidScenarios: {
        select: {
          label: true,
          totalCents: true,
          estimate: {
            select: {
              estimateNumber: true,
              status: true,
              validUntil: true,
              totalCents: true,
              client: { select: { name: true } },
              contact: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  const now = new Date();

  const derivedDeals = briefs.map((brief) => {
    const input: DeriveBriefInput = {
      status: brief.status,
      projectId: brief.projectId,
      clientName: brief.clientName,
      contactName: brief.contact?.name ?? null,
      hasScopeSnapshot: brief.scopeSnapshots.length > 0,
      project: brief.project
        ? {
            id: brief.project.id,
            title: brief.project.name,
            phase: brief.project.phase ?? "",
            status: brief.project.status,
            deletedAt: brief.project.deletedAt,
          }
        : null,
      scenarios: brief.bidScenarios.map((s) => ({
        label: s.label,
        // PE seam (C2): lifecycle totals are integer cents matching the DB rows
        // directly (no conversion at this seam).
        totalCents: s.totalCents,
        estimate: s.estimate
          ? {
              estimateNumber: s.estimate.estimateNumber ?? "",
              status: s.estimate.status,
              validUntil: s.estimate.validUntil,
              totalCents: s.estimate.totalCents,
              clientName: s.estimate.client?.name ?? null,
              contactName: s.estimate.contact?.name ?? null,
            }
          : null,
      })),
    };
    return { brief, derived: deriveDealLifecycle(input, now) };
  });

  const chipCounts = countChips(derivedDeals.map((d) => d.derived));

  const rows: DraftRow[] = derivedDeals.map(({ brief, derived }) => {
    const clientLabel = brief.clientName ?? brief.contact?.name ?? null;
    return {
      briefId: brief.id,
      title: brief.title,
      clientLabel: clientLabel ? compactText(clientLabel, 80) : null,
      stage: derived.stage,
      stageLabel: derived.stageLabel,
      headlineTotalCents: derived.headlineTotalCents,
      headlineIsExpired: derived.headlineIsExpired,
      headlineIsDeclined: derived.headlineIsDeclined,
      headlineEstimateNumber: derived.headlineEstimateNumber,
      pathsFilled: derived.pathsFilled,
      pathsTotal: derived.pathsTotal,
      flags: derived.flags,
      updatedLabel: formatAdminDate(brief.updatedAt),
      href: `/app/project-engine/briefs/${brief.id}`,
      // Deleted projects 404 on the production route, so they get no forward
      // link, only a Repair affordance below. Healthy links use the canonical
      // command href (lands on the producer workbench, not the Production
      // Book). A closed job 404s there too, so it opens its Book, read-only.
      productionHref:
        derived.isPromoted && brief.project && !derived.productionDeleted
          ? derived.productionClosed
            ? projectBookHref(brief.project.id)
            : projectCommandHref(brief.project.id)
          : null,
      productionPhaseLabel: productionPhaseLabel(derived.productionPhase),
      productionStateLabel: derived.productionStateLabel,
      nextMove: nextMoveFor(derived),
      isPromoted: derived.isPromoted,
      isTerminal: derived.isTerminal,
    };
  });

  return (
    <AdminPaperPage width="wide">
      <AdminPaperHeader
        title="Pipeline"
        meta={`${rows.length} deal${rows.length === 1 ? "" : "s"}`}
        summary="Every pre-production deal in one list, each with its current state and the one next action it needs."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/app/project-engine/links"
              className="border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel transition-colors hover:border-steel"
            >
              Live links
            </Link>
            <AddBidButton />
          </div>
        }
      />

      <ProjectDraftsTable rows={rows} chipCounts={chipCounts} />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectEngineLandingScoped(
  ...args: Parameters<typeof ProjectEngineLanding>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectEngineLanding(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
