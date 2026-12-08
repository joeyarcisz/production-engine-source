/**
 * Project Shell wrapper (Phase 1 redesign).
 *
 * Composes the sticky rows that lock to the top of every project page:
 *   1. ProjectShellHeader: project identity + Production Book HOME anchor.
 *   2. Optional intel slot: filled by ProducerIntelSlot when an intelSlot
 *      ReactNode is passed in. Per NO-DASHBOARD-THEATER Rule 5 (new UI
 *      defaults to absent until it has operational content), pages opt in.
 *   3. ProjectCommandBar: universal search + dropdown over the 71-destination
 *      registry in lib/project-nav.ts.
 *
 * The shell does not render any specific page. Children render below the
 * sticky rows; that is where each project page (Production Book root,
 * Overview, Crew, Schedule, etc.) renders.
 *
 * Locked spec: mockups/project-nav-redesign-PHASE1-locked-2026-05-16.html.
 * Implementation plan: mockups/PROJECT-SHELL-REDESIGN-PLAN.md.
 *
 * PR #1 (this PR): components exist in isolation. Not mounted in any live
 * project page. A preview route at /admin/_design-preview/project-shell lets
 * reviewers see the shell on Vercel preview before PR #2 wires it into the
 * real project pages.
 */

import { Suspense, type ReactNode } from "react";
import ProjectShellHeader from "./ProjectShellHeader";
import ProjectCommandBar from "./ProjectCommandBar";
import { ProjectClosedProvider } from "./ProjectClosedContext";
import { BinderDesk, BinderPocket, BinderSpiral } from "./ProjectBinder";
import binderStyles from "./ProjectBinder.module.css";

export interface ProjectShellProps {
  projectId: string;
  title: string;
  clientName?: string | null;
  projectType?: string | null;
  phaseLabel?: string | null;
  /** Closed projects navigate through their existing wrap records. */
  isClosed?: boolean;
  /**
   * The destination key currently rendered. Drives the dropdown highlight.
   * Optional: when omitted, ProjectCommandBar self-derives from the URL.
   */
  currentKey?: string;
  /**
   * True when the rendered page IS the Production Book root. Optional: when
   * omitted, ProjectShellHeader self-derives from the URL.
   */
  isHome?: boolean;
  /**
   * Optional intel slot. When provided, renders as a sticky band between
   * the header and the command bar. Pages opt in by passing a
   * ProducerIntelSlot (or any ReactNode that carries operational content).
   */
  intelSlot?: ReactNode;
  /** Page content. Renders below the sticky rows. */
  children: ReactNode;
}

export default function ProjectShell({
  projectId,
  title,
  clientName,
  projectType,
  phaseLabel,
  isClosed = false,
  currentKey,
  isHome,
  intelSlot,
  children,
}: ProjectShellProps) {
  // min-h-screen is only the floor outside the app pane. Inside it, a rule in
  // app/globals.css sizes the shell to the pane, which is shorter than the screen.
  return (
    <div className="project-shell flex min-h-screen min-w-0 flex-col bg-black">
      {/* One sticky unit: the rows pin together, so no gap can open
          between them regardless of the intel slot's rendered height. */}
      <div className="sticky top-0 z-50">
        <ProjectShellHeader
          projectId={projectId}
          title={title}
          clientName={clientName}
          projectType={projectType}
          phaseLabel={phaseLabel}
          isClosed={isClosed}
          isHome={isHome}
        />
        {intelSlot ?? null}
        <ProjectCommandBar projectId={projectId} currentKey={currentKey} isClosed={isClosed} />
        <BinderSpiral />
      </div>
      {/* PE seam: grid so a short papered tab stretches to the shell floor;
          min-height percentages resolve to auto inside this flex column, which
          left a dark gutter under short cream content. */}
      <main className={`grid min-w-0 flex-1 grid-cols-1 ${binderStyles.frame}`}>
        <ProjectClosedProvider isClosed={isClosed}>{children}</ProjectClosedProvider>
        {/* Binder chrome: rings and divider rail on desktop, footer tabs on
            phones. It draws only in the margins <main> leaves its page. */}
        <Suspense fallback={null}>
          <BinderDesk projectId={projectId} title={title} />
          <BinderPocket projectId={projectId} />
        </Suspense>
      </main>
    </div>
  );
}
