"use client";

/**
 * Sticky project header (row 1 of the locked 3-row shell).
 *
 * Locked spec: `mockups/project-nav-redesign-PHASE1-locked-2026-05-16.html`.
 *
 * Contents (left to right):
 * - Back-to-Projects button (returns to the projects list view)
 * - "PROJECT" eyebrow
 * - Project title (truncates)
 * - Minimal meta: client name + type + phase chip
 *
 * Right side:
 * - The persistent Production Book HOME anchor. Two-tone (dark HOME tag fused
 *   to the steel main label). When viewing the Production Book the button
 *   flips to cyan-outlined to signal "you're already home." Click from any
 *   page to return to the project root.
 */

import { usePathname, useRouter } from "next/navigation";
import { requestProjectNavigation } from "@/lib/treatment-navigation";
import { resolveDestinationFromPathname } from "@/lib/project-nav";
import ProjectAddButton from "./ProjectAddButton";

interface ProjectShellHeaderProps {
  projectId: string;
  title: string;
  clientName?: string | null;
  projectType?: string | null;
  phaseLabel?: string | null;
  isClosed?: boolean;
  /**
   * True when the current page IS the Production Book root. When omitted the
   * header self-derives this from the URL (matches `/projects/:id/book`).
   */
  isHome?: boolean;
  /** Optional override for the home route (defaults to /app/production/projects/[id]/book). */
  homeHref?: string;
  /** Optional override for the back link (defaults to /app/production/projects). */
  projectsListHref?: string;
}

export default function ProjectShellHeader({
  projectId,
  title,
  clientName,
  projectType,
  phaseLabel,
  isClosed = false,
  isHome,
  homeHref,
  projectsListHref,
}: ProjectShellHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  // A closed job keeps the Book as home: it renders read-only
  // (lib/project-utils getReadableProject), and Wrap is one row away.
  const home = homeHref ?? `/app/production/projects/${projectId}/book`;
  const list = projectsListHref ?? `/app/production/projects`;
  const isHomeResolved =
    isHome ?? resolveDestinationFromPathname(pathname ?? "")?.key === "production-book";

  return (
    // Below md the header wraps instead of using fixed grid tracks: Projects and
    // the HOME toggle share the first row when they fit, and the toggle drops to
    // its own row on the narrowest phones rather than overlapping the button.
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 border-b border-card-border bg-gradient-to-b from-[#0d0d0d] to-black px-5 py-3 md:flex-nowrap md:gap-5">
      {/* ── Left: back + identity ── */}
      {/* From md the identity row is a grid, so the title takes its full width
          before client and type get any (minmax(0, max-content) fills before
          the 1fr track), and only truncates once they are down to nothing. */}
      <div className="contents md:grid md:min-w-0 md:flex-1 md:grid-cols-[auto_auto_minmax(0,max-content)] md:items-center lg:grid-cols-[auto_auto_minmax(0,max-content)_minmax(0,1fr)_auto] md:gap-4">
        <button
          type="button"
          onClick={() => requestProjectNavigation(list, (destination) => router.push(destination))}
          title="Back to all projects"
          className="inline-flex w-fit shrink-0 items-center gap-1.5 border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.2em] text-muted transition-colors hover:border-chrome hover:text-steel"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="h-2.5 w-2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 18-6-6 6-6" />
          </svg>
          Projects
        </button>

        <span className="hidden border-r border-card-border pr-3.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted md:inline">
          Project
        </span>

        <h1
          className="order-last min-w-0 basis-full truncate md:order-none md:basis-auto font-[family-name:var(--font-heading)] text-[18px] font-bold uppercase tracking-[0.12em] text-steel"
          title={title}
        >
          {title}
        </h1>

        {/* Client and type take what the title leaves, on one truncating
            line, and drop out entirely when that is under 6rem rather than
            showing a bare ellipsis. The strip under the header names both. */}
        {clientName || projectType ? (
          <div className="@container hidden min-w-0 lg:col-start-4 lg:block">
            <span className="hidden truncate text-[11px] tracking-[0.04em] text-muted @[6rem]:block">
              {[clientName, projectType].filter(Boolean).join(" / ")}
            </span>
          </div>
        ) : null}
        {/* Its own track at its natural width, so it never breaks ("PRE-" over
            "PRODUCTION"). */}
        {phaseLabel ? (
          <span className="hidden justify-self-start whitespace-nowrap border border-card-border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.18em] text-chrome lg:col-start-5 lg:inline-block">
            {phaseLabel}
          </span>
        ) : null}
      </div>

      {/* ── Right: one Add door + Production Book HOME anchor ──
          Add is hidden on closed projects: their pages are read-only, and
          you do not add crew or shoot days to a job that has wrapped. */}
      <div className="flex shrink-0 items-center gap-2.5">
        {!isClosed ? <ProjectAddButton projectId={projectId} /> : null}
        <ProductionBookHomeButton href={home} isActive={isHomeResolved} isClosed={isClosed} />
      </div>
    </header>
  );
}

function ProductionBookHomeButton({ href, isActive, isClosed }: { href: string; isActive: boolean; isClosed: boolean }) {
  const router = useRouter();
  // Two-tone treatment: dark HOME tag fused to a steel main label. When
  // active (you're already on the Production Book root) the button flips
  // to cyan-outlined with the HOME tag inverted.
  return (
    <button
      type="button"
      onClick={() => requestProjectNavigation(href, (destination) => router.push(destination))}
      aria-current={isActive ? "page" : undefined}
      title={isClosed
        ? "This project is closed, so its Production Book is read-only. Reopen it from Wrap to make changes."
        : "Production Book is this project's home. Click from any page to return to the root."}
      className={`inline-flex items-stretch font-[family-name:var(--font-heading)] font-bold uppercase transition-colors ${
        isActive
          ? "bg-transparent outline outline-1 -outline-offset-1 outline-[#6DC3D6] text-[#6DC3D6] hover:bg-[#6DC3D6]/[0.06] hover:text-white"
          : "bg-steel text-black hover:bg-white"
      }`}
    >
      <span
        className={`flex items-center px-2 text-[9px] tracking-[0.28em] font-bold sm:px-3 ${
          isActive ? "bg-[#6DC3D6] text-black" : "bg-black text-steel"
        }`}
      >
        Home
      </span>
      <span className="flex items-center gap-2.5 px-2.5 py-2 text-[10px] tracking-[0.12em] sm:px-4 sm:py-3 sm:text-[12px] sm:tracking-[0.18em]">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="hidden h-3.5 w-3.5 sm:block">
          <path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4V4z" />
          <path d="M4 4v16" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
        Production Book
      </span>
    </button>
  );
}
