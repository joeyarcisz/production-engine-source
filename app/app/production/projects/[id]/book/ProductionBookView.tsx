/**
 * Production Book view. (GLM Admin clone, module 3 wave 4B.)
 *
 * The project root. Auto-aggregates from project data into a producer's
 * canonical binder layout.
 *
 * Rendered inside the project shell at /app/production/projects/[id]/book.
 *
 * Composition rules followed here:
 *   - Sections with real data render as full blocks.
 *   - Sections without data render as compact strips per
 *     NO-DASHBOARD-THEATER Rule 1 (no placeholder paragraphs, no
 *     "this becomes useful when X" copy, no zero-value tiles).
 *   - Each section's Open button routes to the existing destination
 *     for that work.
 */

import { formatAdminDate } from "@/lib/dates";
import { phaseLabel } from "@/lib/project-phase";
import { closedProjectOpensHref } from "@/lib/project-nav";
import { projectBriefStatus, type ProjectSetupNextAction } from "@/lib/project-setup-next-action";
import { buildBudgetWorkSurface } from "@/lib/project-budget-work-surface";
import {
  isExternalHref,
  resolveProjectScopeHref,
} from "@/lib/project-scope-url";
import type { ReconcileFlag } from "@/lib/project-engine/promote-handoff";
import type {
  ProjectBudgetDetail,
  ProjectDetail,
} from "@/lib/production-types";
import ProductionBookCoverActions from "./ProductionBookCoverActions";
import type { ClosedJobClientLinks } from "./ClosedJobLinkRevokes";
import ProductionBookCoverMetaEditor from "./ProductionBookCoverMetaEditor";
import ProductionBookLogoManager from "./ProductionBookLogoManager";
import ProductionCompanyLogo from "./ProductionCompanyLogo";
import ProductionBookTitleEditor from "./ProductionBookTitleEditor";
import ExternalLinksPanel, { type BookExternalLink } from "./ExternalLinksPanel";

export interface LocationsSummary {
  /** Total ProjectLocations not in RELEASED status. */
  activeCount: number;
  /** Total ProjectLocations regardless of status. Used for "all" link copy. */
  totalCount: number;
  /** ProjectLocations whose Location has one or more linked Permits. */
  permitLinkedCount: number;
  /** ProjectLocations whose Location is referenced by a project ScheduleDay. */
  shootDayLinkedCount: number;
  /** Best-guess primary/hero location, resolved server-side. */
  primary: {
    id: string;
    name: string;
    role: string | null;
    status: string;
    placeLabel: string | null;
  } | null;
}

export interface CinematographyPlanSnapshot {
  id: string;
  title: string;
  status: string;
  audience: string;
  needsDpConfirmation: boolean;
  currentVersion: number;
  includedInProductionBook: boolean;
  versions: Array<{
    id: string;
    version: number;
    look: string;
    cameraAndLensing: string;
    lighting: string;
  }>;
  actions: Array<{ id: string; status: string }>;
  gearSuggestions: Array<{ id: string; status: string }>;
  notes: Array<{ id: string }>;
}

export interface ProductionBookSnapshot {
  project: ProductionBookProject;
  /** Null when the underlying count query failed; render "Unavailable". */
  documentsCount: number | null;
  /** Null when the underlying count query failed; render "Unavailable". */
  castCount: number | null;
  locationsCount: number;
  locationsSummary: LocationsSummary;
  cinematographyPlans: CinematographyPlanSnapshot[];
  generatedAt: Date;
  nextAction: ProjectSetupNextAction | null;
  /**
   * True for a closed job. The Book renders it read-only: its editors hide
   * themselves (useProjectClosed), and a chapter door into a page that still
   * 404s a closed job is dropped here.
   */
  readOnly: boolean;
  /** The client links the job still holds; a closed cover offers their revoke. */
  clientLinks: ClosedJobClientLinks;
  /** Prompt 6: divergence between this project and its originating brief. */
  reconcileFlags: ReconcileFlag[];
  /** Prompt 6: the frozen origin brief + whether it changed since promotion. */
  briefSnapshot: {
    briefId: string;
    briefTitle: string;
    snapshotAt: string;
    changedSince: boolean;
  } | null;
  /** Prompt 6: the estimate that seeded the project budget (traceability). */
  sourceEstimate: { id: string; estimateNumber: string } | null;
  /** The newest treatment version. Null when there is none or the read failed. */
  treatment: BookTreatment | null;
  /** The project's safety plan. Null when there is none or the read failed. */
  safety: BookSafety | null;
  /** Null when the read failed; render "Unavailable". */
  deliverables: BookDeliverable[] | null;
  /** Wrap records written before or during wrap. Null when the read failed. */
  wrap: BookWrap | null;
  /** The workspace's own identity, printed beside the client's. */
  workspaceBrand: { companyName: string; logoUrl: string | null };
  /** Links to this job's assets in other tools, made through the REST API. Empty when there are none or the read failed. */
  externalLinks: BookExternalLink[];
}

export interface BookTreatment {
  title: string;
  status: string;
  version: number;
  tagline: string | null;
  directorName: string | null;
  slideCount: number;
}

export interface BookSafety {
  hospitalName: string | null;
  hospitalDistance: string | null;
  emergencyContactCount: number;
  riskCount: number;
  /** Risks not yet mitigated or accepted. */
  openRiskCount: number;
  equipmentCount: number;
  certificationCount: number;
  fileCount: number;
}

export interface BookDeliverable {
  id: string;
  title: string;
  status: string;
  platform: string | null;
  dueDate: string | null;
}

export interface BookWrap {
  latestPacketVersion: number | null;
  openIssueCount: number;
  archiveRecordCount: number;
  learningCaptured: boolean;
}

type ProductionBookProject = ProjectDetail & {
  budget?: (ProjectBudgetDetail & { grandTotalCents?: number }) | null;
};

function formatBookMoneyCents(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export default function ProductionBookView({
  snapshot,
}: {
  snapshot: ProductionBookSnapshot;
}) {
  const { project } = snapshot;
  const projectId = project.id;
  // PE seam: donor /admin/production lives at /app/production.
  const tabHref = (tab: string) =>
    `/app/production/projects/${projectId}?tab=${tab}`;
  const phaseHref = (segment: string) =>
    `/app/production/projects/${projectId}/${segment}`;

  const chapters: BookSectionData[] = [
    buildBriefSection(project, snapshot.briefSnapshot),
    buildTreatmentSection(project, snapshot.treatment),
    buildCreativeSection(project, tabHref),
    buildCinematographySection(project, snapshot.cinematographyPlans),
    buildCastCrewSection(project, snapshot.castCount, tabHref),
    buildLocationsSection(project, snapshot.locationsSummary),
    buildLogisticsSection(project, tabHref),
    buildSafetySection(snapshot.safety, tabHref),
    buildCallSheetsSection(project, tabHref),
    buildBudgetSection(project, snapshot.sourceEstimate),
    buildDocumentsSection(snapshot.documentsCount, tabHref),
    buildDeliverablesSection(snapshot.deliverables, tabHref),
    buildWrapSection(project, snapshot.wrap, phaseHref),
  ];

  const sections = snapshot.readOnly
    ? chapters.map((section) =>
        section.open && !closedProjectOpensHref(section.open.href, projectId)
          ? { ...section, open: undefined }
          : section,
      )
    : chapters;

  const populatedCount = sections.filter((s) => s.populated).length;
  const totalCount = sections.length;
  const nextAction = snapshot.nextAction;

  // The book sits on paper, like every other workspace page. The ground is
  // full-bleed under the project shell's dark rows; the column stays 1180px.
  return (
    <div className="admin-paper">
      <div className="mx-auto max-w-[1180px] px-8 pb-24 pt-0">
        {nextAction ? (
          <section aria-label="Suggested next step" className="flex flex-col gap-3 border-b border-card-border py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-steel">{nextAction.title ?? "Suggested next step"}</h2>
              {nextAction.detail ? <p className="mt-1 text-sm text-chrome">{nextAction.detail}</p> : null}
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-chrome">{nextAction.reason}</p>
            </div>
            <div className="flex shrink-0 flex-col gap-1 sm:items-end">
              <a href={nextAction.href} className="inline-flex items-center justify-center bg-steel px-4 py-3 text-sm font-medium text-black transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-steel">
                {nextAction.label}
              </a>
              {nextAction.secondary ? (
                <a href={nextAction.secondary.href} className="inline-flex min-h-11 items-center justify-center px-2 py-2 text-sm text-chrome underline underline-offset-4 hover:text-steel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel">
                  {nextAction.secondary.label}
                </a>
              ) : null}
            </div>
          </section>
        ) : null}
        <BookCover
          project={project}
          generatedAt={snapshot.generatedAt}
          clientLinks={snapshot.clientLinks}
        />
        <ReconciliationBanner
          flags={snapshot.reconcileFlags}
          briefId={snapshot.briefSnapshot?.briefId ?? null}
        />
        <ProductionCompanyLogo
          companyName={snapshot.workspaceBrand.companyName}
          logoUrl={snapshot.workspaceBrand.logoUrl}
        />
        <ProductionBookLogoManager
          projectId={project.id}
          clientName={project.clientName}
          initialLogoUrl={project.clientLogoUrl}
        />
        <BookProgress
          sections={sections}
          populated={populatedCount}
          total={totalCount}
        />
        <div className="divide-y divide-card-border">
          {sections.map((section, index) => (
            <BookSection
              key={section.title}
              section={section}
              index={index + 1}
            />
          ))}
        </div>
        <ExternalLinksPanel links={snapshot.externalLinks} />
      </div>
    </div>
  );
}

function latestCinematographyVersion(plan: CinematographyPlanSnapshot) {
  return plan.versions[0] ?? null;
}

function excerpt(value: string, max = 210) {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}...`;
}

function buildCinematographySection(
  project: ProjectDetail,
  plans: CinematographyPlanSnapshot[],
): BookSectionData {
  const plan =
    plans.find((item) => item.includedInProductionBook) ?? plans[0] ?? null;
  const version = plan ? latestCinematographyVersion(plan) : null;
  const populated = Boolean(plan && version);

  return {
    title: "Cinematography Plan",
    status: populated
      ? plan!.needsDpConfirmation
        ? "caution"
        : "ready"
      : "empty",
    statusLabel: populated
      ? plan!.needsDpConfirmation
        ? "DP confirm"
        : formatSectionLabel(plan!.status)
      : undefined,
    populated,
    body:
      populated && version ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kv label="Version" value={`v${plan!.currentVersion}`} />
            <Kv label="Audience" value={formatSectionLabel(plan!.audience)} />
            <Kv
              label="Extracted Work"
              value={`${plan!.gearSuggestions.length} gear · ${plan!.actions.length} actions`}
            />
          </div>
          <div className="space-y-2">
            {version.look ? (
              <PlanExcerpt label="The Look" value={version.look} />
            ) : null}
            {version.cameraAndLensing ? (
              <PlanExcerpt
                label="Camera & Lensing"
                value={version.cameraAndLensing}
              />
            ) : null}
            {version.lighting ? (
              <PlanExcerpt label="The Lighting" value={version.lighting} />
            ) : null}
          </div>
        </div>
      ) : undefined,
    open: {
      label: "Open Cinematography AI",
      href: `/app/production/projects/${project.id}/cinematography-ai`,
    },
  };
}

/* ─────────────────────────────────────────────────────────────────────
 * Cover
 * ────────────────────────────────────────────────────────────────── */

function BookCover({
  project,
  generatedAt,
  clientLinks,
}: {
  project: ProjectDetail;
  generatedAt: Date;
  clientLinks: ClosedJobClientLinks;
}) {
  return (
    <header className="border-b border-card-border py-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.28em] text-[#6DC3D6]">
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full bg-[#6DC3D6]"
              style={{ boxShadow: "0 0 8px rgba(109,195,214,0.6)" }}
            />
            Production Book
          </div>

          <ProductionBookTitleEditor
            projectId={project.id}
            initialTitle={project.title || "Untitled Project"}
          />
          {project.clientName ? (
            <h2 className="mt-2 font-[family-name:var(--font-heading)] text-base font-medium uppercase tracking-[0.08em] text-chrome [overflow-wrap:anywhere] sm:text-xl md:text-[22px]">
              {project.clientName}
            </h2>
          ) : null}

          {project.description ? (
            <p className="mt-4 max-w-[720px] border-l-2 border-[#6DC3D6] pl-3.5 text-[13px] italic leading-7 text-chrome">
              {project.description}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col items-stretch gap-2 lg:items-end">
          <ProductionBookCoverActions projectId={project.id} clientLinks={clientLinks} />
          <div className="mt-2 font-[family-name:var(--font-mono,monospace)] text-[10px] tracking-[0.04em] text-muted">
            Snapshot{" "}
            {formatAdminDate(generatedAt, {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </div>
        </div>
      </div>

      <ProductionBookCoverMetaEditor project={project} />
    </header>
  );
}

/* ─────────────────────────────────────────────────────────────────────
 * Progress bar
 * ────────────────────────────────────────────────────────────────── */

function BookProgress({
  sections,
  populated,
  total,
}: {
  sections: BookSectionData[];
  populated: number;
  total: number;
}) {
  return (
    <div className="flex items-center gap-5 border-b border-card-border py-5 text-[12px] text-chrome">
      <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-muted">
        Book Progress
      </span>
      <div className="flex flex-1 gap-1">
        {sections.map((section) => (
          <span
            key={section.title}
            className={`h-1 flex-1 ${segmentClass(section.status)}`}
            aria-label={`${section.title} ${section.status}`}
          />
        ))}
      </div>
      <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-steel">
        {populated} / {total} sections populated
      </span>
    </div>
  );
}

function segmentClass(status: SectionStatus): string {
  switch (status) {
    case "ready":
      return "bg-emerald-300/70";
    case "caution":
      return "bg-amber-300/70";
    case "blocked":
      return "bg-rose-300/70";
    case "empty":
    default:
      return "bg-card-border";
  }
}

/* ─────────────────────────────────────────────────────────────────────
 * Section
 * ────────────────────────────────────────────────────────────────── */

type SectionStatus = "ready" | "caution" | "blocked" | "empty";

interface BookSectionData {
  title: string;
  status: SectionStatus;
  /** True if there is real content to render inside the body. */
  populated: boolean;
  /** Status label rendered as a small badge. Optional; omit when not useful. */
  statusLabel?: string;
  /** Body content. Only rendered when populated is true. */
  body?: React.ReactNode;
  /** Optional Open button label + href. Omit to render no Open affordance. */
  open?: { label: string; href: string };
}

function BookSection({
  section,
  index,
}: {
  section: BookSectionData;
  index: number;
}) {
  const openIsExternal = section.open
    ? isExternalHref(section.open.href)
    : false;

  const hasBody = Boolean(section.populated && section.body);

  /* Thirteen chapters drawn open ran the book to 3,232px, and the chapter you
     came for was never the one on screen. The header row carries the whole
     state of a chapter already, its name, its status and the door into it, so
     the closed book is the table of contents and a chapter opens where it
     sits. A chapter with nothing in it never had a body to open, so it stays
     the plain strip it already was. */
  const header = (
    <>
      <div className="flex min-w-0 items-baseline gap-3">
        {hasBody ? (
          <span
            aria-hidden="true"
            className="shrink-0 text-[9px] text-muted transition-transform group-open:rotate-90"
          >
            &#9654;
          </span>
        ) : null}
        {/* On a phone the title and its chip did not fit one line, and the
            shrink-0 chip pushed the whole page sideways. They wrap as a pair,
            so the chip drops under the title's own left edge. */}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <h3 className="min-w-0 font-[family-name:var(--font-heading)] text-[15px] font-bold uppercase tracking-[0.12em] text-steel [overflow-wrap:anywhere] sm:text-[17px]">
            {section.title}
          </h3>
          {section.statusLabel ? (
            <span
              className={`shrink-0 border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] ${badgeClass(section.status)}`}
            >
              {section.statusLabel}
            </span>
          ) : null}
        </div>
      </div>
      {section.open ? (
        <a
          href={section.open.href}
          target={openIsExternal ? "_blank" : undefined}
          rel={openIsExternal ? "noreferrer" : undefined}
          className="shrink-0 border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[9px] font-semibold uppercase tracking-[0.2em] text-chrome transition-colors hover:border-chrome hover:text-steel"
        >
          {section.open.label}
        </a>
      ) : null}
    </>
  );

  return (
    <section className="grid grid-cols-[40px_1fr] gap-4 border-b border-card-border/50 py-5 last:border-b-0 sm:grid-cols-[64px_1fr] sm:gap-7">
      <div className="pt-1 font-[family-name:var(--font-heading)] text-[24px] font-bold leading-none tracking-[0.02em] text-[#666666] sm:text-[32px]">
        {String(index).padStart(2, "0")}
      </div>
      {hasBody ? (
        <details className="group min-w-0">
          <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-4 [&::-webkit-details-marker]:hidden">
            {header}
          </summary>
          <div className="mt-3 text-[13px] leading-7 text-chrome">
            {section.body}
          </div>
        </details>
      ) : (
        <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-4">
          {header}
        </header>
      )}
    </section>
  );
}

function badgeClass(status: SectionStatus): string {
  switch (status) {
    case "ready":
      return "border-emerald-300/40 text-emerald-200";
    case "caution":
      return "border-amber-300/40 text-amber-200";
    case "blocked":
      return "border-rose-300/40 text-rose-200";
    case "empty":
    default:
      return "border-card-border text-muted";
  }
}

/* ─────────────────────────────────────────────────────────────────────
 * Section builders. Each consumes real project data; sections without
 * useful data collapse to a compact strip (header + Open button only).
 * ────────────────────────────────────────────────────────────────── */

/** Prompt 6: surface divergence between the project and its originating brief
 *  rather than letting them silently differ. Read-only. */
function ReconciliationBanner({
  flags,
  briefId,
}: {
  flags: ReconcileFlag[];
  briefId: string | null;
}) {
  if (flags.length === 0) return null;
  return (
    <div className="mt-4 border border-red-400/30 bg-red-500/[0.07] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-red-300">
            Brief reconciliation: {flags.length}{" "}
            {flags.length === 1 ? "field differs" : "fields differ"} from the
            originating brief
          </p>
          <ul className="mt-2 space-y-1">
            {flags.map((f) => (
              <li key={f.field} className="text-xs text-chrome">
                <span className="text-red-200">{f.label}.</span>{" "}
                <span className="text-muted">
                  Brief: {f.briefValue} · Project: {f.projectValue}
                </span>
              </li>
            ))}
          </ul>
        </div>
        {briefId && (
          <a
            href={`/app/project-engine/briefs/${briefId}`}
            className="shrink-0 border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest text-steel hover:border-steel"
          >
            Open originating brief →
          </a>
        )}
      </div>
    </div>
  );
}

function buildBriefSection(
  project: ProjectDetail,
  briefSnapshot: ProductionBookSnapshot["briefSnapshot"],
): BookSectionData {
  const briefStatus = projectBriefStatus(project, Boolean(briefSnapshot));
  const hasBrief = Boolean(briefStatus);
  const scopeHref = resolveProjectScopeHref(project);
  const snapWhen = briefSnapshot
    ? formatAdminDate(new Date(briefSnapshot.snapshotAt), {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;
  return {
    title: "Brief & Scope",
    status: hasBrief ? "ready" : "empty",
    statusLabel: briefStatus ?? undefined,
    populated: hasBrief,
    body: hasBrief && (briefSnapshot || project.description?.trim() || project.deliverableNotes?.trim()) ? (
      <div className="space-y-3">
        {briefSnapshot && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-card-border pb-2">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Snapshot taken {snapWhen}
            </span>
            {briefSnapshot.changedSince && (
              <span className="border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] uppercase tracking-widest text-amber-200">
                Originating brief changed since promotion
              </span>
            )}
            <a
              href={`/app/project-engine/briefs/${briefSnapshot.briefId}`}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white"
            >
              {briefSnapshot.changedSince
                ? "Review and re-sync →"
                : "Review originating brief →"}
            </a>
          </div>
        )}
        {project.description ? <p>{project.description}</p> : null}
        {project.deliverableNotes ? (
          <p className="text-muted">
            <span className="text-steel">Deliverables: </span>
            {project.deliverableNotes}
          </p>
        ) : null}
      </div>
    ) : undefined,
    open: { label: "Open Scope", href: scopeHref },
  };
}

function buildTreatmentSection(
  project: ProjectDetail,
  treatment: BookTreatment | null,
): BookSectionData {
  // Reads the Treatment table the treatment page writes. It used to count a
  // Director name on the project as a treatment, so a project with a real
  // deck and no director read empty, and one with a director and no deck read
  // "In Progress". Project notes are internal producer context and still
  // never roll into the book surface.
  const open = {
    label: "Open Treatment",
    href: `/app/production/projects/${project.id}/treatment`,
  };
  if (!treatment) {
    return { title: "Director's Treatment", status: "empty", populated: false, open };
  }
  const director = treatment.directorName ?? project.director;
  return {
    title: "Director's Treatment",
    status: treatment.status === "APPROVED" ? "ready" : "caution",
    statusLabel: `v${treatment.version} ${formatSectionLabel(treatment.status.toLowerCase())}`,
    populated: true,
    body: (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Kv label="Treatment" value={treatment.title} />
        {director ? <Kv label="Director" value={director} /> : null}
        {treatment.tagline ? <Kv label="Tagline" value={treatment.tagline} /> : null}
        <Kv
          label="Deck"
          value={`${treatment.slideCount} slide${treatment.slideCount === 1 ? "" : "s"}`}
        />
      </div>
    ),
    open,
  };
}

function buildCreativeSection(
  project: ProjectDetail,
  tabHref: (tab: string) => string,
): BookSectionData {
  const shotListsCount = project.shotLists?.length ?? 0;
  const populated = shotListsCount > 0;
  return {
    title: "Creative Package",
    status: populated ? "caution" : "empty",
    statusLabel: populated ? "In Progress" : undefined,
    populated,
    body: populated ? (
      // Script, storyboard, and visual references will roll up here once those
      // Phase 2 pages ship. Note kept in code, not the rendered view, so the
      // default UI carries no future-phase copy (NO-DASHBOARD-THEATER 2/7).
      <p>
        <span className="text-steel">
          {shotListsCount} shot list{shotListsCount === 1 ? "" : "s"}
        </span>{" "}
        attached.
      </p>
    ) : undefined,
    open: { label: "Open Shot Lists", href: tabHref("shotlists") },
  };
}

function buildCastCrewSection(
  project: ProjectDetail,
  castCount: number | null,
  tabHref: (tab: string) => string,
): BookSectionData {
  const crewCount = project.projectCrew?.length ?? 0;
  const castUnavailable = castCount === null;
  const castSafe = castCount ?? 0;
  const populated = crewCount > 0 || castSafe > 0;
  const statusLabel = castUnavailable
    ? "Cast count unavailable"
    : populated
      ? `${crewCount + castSafe} on roster`
      : undefined;
  return {
    title: "Cast & Crew",
    status: populated ? "ready" : "empty",
    statusLabel,
    populated,
    body: populated ? (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Kv
          label="Crew"
          value={crewCount > 0 ? `${crewCount} confirmed` : "No crew yet"}
        />
        <Kv
          label="Cast"
          value={
            castUnavailable
              ? "Unavailable"
              : castSafe > 0
                ? `${castSafe} on roster`
                : "No cast yet"
          }
        />
      </div>
    ) : undefined,
    open: { label: "Open Crew", href: tabHref("crew") },
  };
}

function buildLocationsSection(
  project: ProjectDetail,
  summary: LocationsSummary,
): BookSectionData {
  const populated = summary.totalCount > 0;

  if (!populated) {
    return {
      title: "Locations",
      status: "empty",
      populated: false,
    };
  }

  const primary = summary.primary;
  const primaryRoleLabel = primary
    ? (primary.role ?? formatProjectLocationStatus(primary.status))
    : null;

  return {
    title: "Locations",
    status: "ready",
    statusLabel: `${summary.activeCount} active`,
    populated: true,
    body: (
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px]">
          <span className="text-steel">
            {summary.activeCount} active location
            {summary.activeCount === 1 ? "" : "s"}
          </span>
          {summary.permitLinkedCount > 0 ? (
            <span className="text-muted">
              {summary.permitLinkedCount} permit-linked
            </span>
          ) : null}
          {summary.shootDayLinkedCount > 0 ? (
            <span className="text-muted">
              {summary.shootDayLinkedCount} shoot-day linked
            </span>
          ) : null}
        </div>
        {primary ? (
          <div className="border-l-2 border-[#6DC3D6] pl-3.5">
            <div className="font-[family-name:var(--font-heading)] text-[15px] font-semibold uppercase tracking-[0.06em] text-steel [overflow-wrap:anywhere]">
              {primary.name}
            </div>
            <div className="mt-0.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-[#6DC3D6]">
              {primaryRoleLabel}
            </div>
            {primary.placeLabel ? (
              <div className="mt-1 text-[12px] text-muted">
                {primary.placeLabel}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    ),
    open: {
      label: "Open Locations",
      href: `/app/production/projects/${project.id}?tab=locations`,
    },
  };
}

function buildLogisticsSection(
  project: ProjectDetail,
  tabHref: (tab: string) => string,
): BookSectionData {
  const scheduleDays = project.scheduleDays?.length ?? 0;
  const equipment = project.projectEquipment?.length ?? 0;
  const populated = scheduleDays > 0 || equipment > 0;
  return {
    title: "Logistics",
    status: populated ? "ready" : "empty",
    statusLabel: populated
      ? `${scheduleDays} day${scheduleDays === 1 ? "" : "s"} · ${equipment} gear`
      : undefined,
    populated,
    body: populated ? (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Kv
          label="Schedule"
          value={
            scheduleDays > 0
              ? `${scheduleDays} day${scheduleDays === 1 ? "" : "s"}`
              : "Not set"
          }
        />
        <Kv
          label="Equipment"
          value={
            equipment > 0
              ? `${equipment} item${equipment === 1 ? "" : "s"}`
              : "None"
          }
        />
      </div>
    ) : undefined,
    open: { label: "Open Schedule", href: tabHref("schedule") },
  };
}

function formatProjectLocationStatus(status: string): string {
  switch (status) {
    case "CONFIRMED":
      return "Confirmed";
    case "SCOUTING":
      return "Scouting";
    case "HOLD":
      return "On Hold";
    case "NEEDS_PERMIT":
      return "Needs Permit";
    case "BLOCKED":
      return "Needs Attention";
    case "RELEASED":
      return "Released";
    default:
      return status;
  }
}

function buildSafetySection(
  safety: BookSafety | null,
  tabHref: (tab: string) => string,
): BookSectionData {
  const open = { label: "Open Safety", href: tabHref("safety") };
  if (!safety) {
    return { title: "Safety & Compliance", status: "empty", populated: false, open };
  }
  const plural = (count: number, word: string) =>
    `${count} ${word}${count === 1 ? "" : "s"}`;
  return {
    title: "Safety & Compliance",
    status: safety.openRiskCount > 0 ? "caution" : "ready",
    statusLabel:
      safety.openRiskCount > 0
        ? `${plural(safety.openRiskCount, "open risk")}`
        : "Risks mitigated",
    populated: true,
    body: (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {safety.hospitalName ? (
          <Kv
            label="Nearest hospital"
            value={
              safety.hospitalDistance
                ? `${safety.hospitalName} (${safety.hospitalDistance})`
                : safety.hospitalName
            }
          />
        ) : null}
        <Kv label="Emergency contacts" value={plural(safety.emergencyContactCount, "contact")} />
        <Kv
          label="Risk register"
          value={`${plural(safety.riskCount, "risk")}, ${safety.openRiskCount} open`}
        />
        <Kv
          label="Equipment and certifications"
          value={`${plural(safety.equipmentCount, "item")}, ${plural(safety.certificationCount, "certification")}`}
        />
        {safety.fileCount > 0 ? (
          <Kv label="Safety files" value={plural(safety.fileCount, "file")} />
        ) : null}
      </div>
    ),
    open,
  };
}

function buildCallSheetsSection(
  project: ProjectDetail,
  tabHref: (tab: string) => string,
): BookSectionData {
  const count = project.callSheets?.length ?? 0;
  const populated = count > 0;
  return {
    title: "Call Sheets",
    status: populated ? "ready" : "empty",
    statusLabel: populated ? `${count} on file` : undefined,
    populated,
    body: populated ? (
      <ul className="space-y-1">
        {project.callSheets!.slice(0, 4).map((cs) => (
          <li key={cs.id} className="flex items-baseline justify-between gap-3">
            <span className="text-steel">
              {cs.shootDate
                ? formatAdminDate(cs.shootDate, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })
                : "Date pending"}
            </span>
            <span className="text-muted">
              {cs.locationName ?? "Location TBD"}
            </span>
          </li>
        ))}
        {count > 4 ? <li className="text-muted">+{count - 4} more</li> : null}
      </ul>
    ) : undefined,
    open: { label: "Open Call Sheets", href: tabHref("callsheets") },
  };
}

function buildBudgetSection(
  project: ProductionBookProject,
  sourceEstimate: ProductionBookSnapshot["sourceEstimate"],
): BookSectionData {
  const low = project.budgetLow;
  const high = project.budgetHigh;
  const budgetSurface = buildBudgetWorkSurface(project.budget);
  const hasBudgetRange = low != null || high != null;
  const populated =
    hasBudgetRange ||
    budgetSurface.structuredTotal != null ||
    budgetSurface.lineItemCount > 0;
  const budgetRange =
    low != null && high != null
      ? `$${low.toLocaleString()} to $${high.toLocaleString()}`
      : low != null || high != null
        ? `$${(low ?? high)!.toLocaleString()}`
        : "Not set";
  return {
    title: "Budget & Finance",
    status: populated ? "ready" : "empty",
    statusLabel: populated ? "Budget visible" : undefined,
    populated,
    body: populated ? (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {hasBudgetRange ? (
            <Kv label="Client Range" value={budgetRange} />
          ) : null}
          {budgetSurface.structuredTotal != null ? (
            <Kv
              label="Structured Budget"
              value={
                project.budget?.grandTotalCents != null
                  ? formatBookMoneyCents(project.budget.grandTotalCents)
                  : `$${budgetSurface.structuredTotal.toLocaleString()}`
              }
            />
          ) : null}
        </div>
        {sourceEstimate && (
          <p className="text-xs text-muted">
            Budget seeded from estimate{" "}
            <a
              href={`/app/estimates/${sourceEstimate.id}`}
              className="text-steel hover:text-white"
            >
              {sourceEstimate.estimateNumber} →
            </a>
          </p>
        )}
      </div>
    ) : undefined,
    open: {
      label: "Open Budget",
      href: `/app/production/projects/${project.id}?tab=budget`,
    },
  };
}

function buildDocumentsSection(documentsCount: number | null, tabHref: (tab: string) => string): BookSectionData {
  if (documentsCount === null) {
    // Count query failed. Collapse to a strip
    // with an "Unavailable" badge per NO-DASHBOARD-THEATER Rule 1 / Rule 3,
    // instead of rendering a misleading "0 documents" body.
    return {
      title: "Documents & Agreements",
      status: "empty",
      statusLabel: "Unavailable",
      populated: false,
    };
  }
  const populated = documentsCount > 0;
  return {
    title: "Documents & Agreements",
    status: populated ? "ready" : "empty",
    statusLabel: populated ? `${documentsCount} on file` : undefined,
    populated,
    body: populated ? (
      <p>
        <span className="text-steel">{documentsCount}</span> document
        {documentsCount === 1 ? "" : "s"} attached to this project.{" "}
        <a href={tabHref("documents")} className="text-steel hover:text-white">
          Open Documents
        </a>
      </p>
    ) : undefined,
  };
}

function buildDeliverablesSection(
  deliverables: BookDeliverable[] | null,
  tabHref: (tab: string) => string,
): BookSectionData {
  const open = { label: "Open Deliverables", href: tabHref("media") };
  if (deliverables === null) {
    // Same rule as Documents: a failed read says so, never a false zero.
    return {
      title: "Deliverables & Post",
      status: "empty",
      statusLabel: "Unavailable",
      populated: false,
      open,
    };
  }
  if (deliverables.length === 0) {
    return { title: "Deliverables & Post", status: "empty", populated: false, open };
  }
  const done = deliverables.filter(
    (item) => item.status === "DELIVERED" || item.status === "APPROVED",
  ).length;
  return {
    title: "Deliverables & Post",
    status: done === deliverables.length ? "ready" : "caution",
    statusLabel: `${done} of ${deliverables.length} approved or delivered`,
    populated: true,
    body: (
      <ul className="space-y-1">
        {deliverables.slice(0, 5).map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-3">
            <span className="text-steel">{item.title}</span>
            <span className="text-muted">
              {formatSectionLabel(item.status.toLowerCase())}
              {item.dueDate
                ? `, due ${formatAdminDate(item.dueDate, { month: "short", day: "numeric" })}`
                : ""}
            </span>
          </li>
        ))}
        {deliverables.length > 5 ? (
          <li className="text-muted">+{deliverables.length - 5} more</li>
        ) : null}
      </ul>
    ),
    open,
  };
}

function buildWrapSection(
  project: ProjectDetail,
  wrap: BookWrap | null,
  phaseHref: (segment: string) => string,
): BookSectionData {
  const inWrap = project.phase === "wrap" || project.phase === "closed";
  // Wrap records start before the phase does: a test day gets archived, an
  // issue gets logged on set. A book that only counted the phase showed an
  // empty Wrap section on a project that already held its wrap packet.
  const hasRecords = Boolean(
    wrap &&
      (wrap.latestPacketVersion !== null ||
        wrap.openIssueCount > 0 ||
        wrap.archiveRecordCount > 0 ||
        wrap.learningCaptured),
  );
  const populated = inWrap || hasRecords;
  return {
    title: "Wrap & Archive",
    status: populated ? "caution" : "empty",
    statusLabel: inWrap ? "Wrapping" : hasRecords ? "Records started" : undefined,
    populated,
    body: populated ? (
      <div className="space-y-3">
        {inWrap ? (
          <p>
            Project is in {phaseLabel(project.phase)}. Wrap packet and closeouts
            available in the Wrap workspace.
          </p>
        ) : null}
        {wrap ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Kv
              label="Wrap packet"
              value={
                wrap.latestPacketVersion !== null
                  ? `Version ${wrap.latestPacketVersion} compiled`
                  : "Not compiled yet"
              }
            />
            <Kv label="Open wrap issues" value={String(wrap.openIssueCount)} />
            <Kv label="Archive records" value={String(wrap.archiveRecordCount)} />
            <Kv label="Lessons learned" value={wrap.learningCaptured ? "Captured" : "Not captured yet"} />
          </div>
        ) : null}
      </div>
    ) : undefined,
    open: { label: "Open Wrap", href: phaseHref("wrap") },
  };
}

/* ─────────────────────────────────────────────────────────────────────
 * Small key/value primitive used across sections.
 * ────────────────────────────────────────────────────────────────── */

function formatSectionLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function PlanExcerpt({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l border-card-border pl-3">
      <div className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.2em] text-muted">
        {label}
      </div>
      <div className="mt-1 text-[13px] text-chrome">{excerpt(value)}</div>
    </div>
  );
}

function Kv({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l border-card-border pl-3">
      <div className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.2em] text-muted">
        {label}
      </div>
      <div className="mt-1 text-[13px] text-steel">{value}</div>
    </div>
  );
}
