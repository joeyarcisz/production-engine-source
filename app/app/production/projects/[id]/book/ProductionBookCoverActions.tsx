"use client";

/**
 * Share / Send action on the Production Book cover.
 *
 * Wraps the existing ShareBookPanel (which mints + revokes the public
 * share token for the production book). The panel is the same one the
 * old Overview tab used; here it's surfaced on the new project root.
 */

import { useState } from "react";
import { ShareBookPanel } from "@/components/production-book/ShareBookPanel";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import ClosedJobLinkRevokes, { type ClosedJobClientLinks } from "./ClosedJobLinkRevokes";

interface ProductionBookCoverActionsProps {
  projectId: string;
  clientLinks: ClosedJobClientLinks;
}

export default function ProductionBookCoverActions({
  projectId,
  clientLinks,
}: ProductionBookCoverActionsProps) {
  const [showShare, setShowShare] = useState(false);
  const closed = useProjectClosed();
  // Closing a job shuts its client links, so a closed Book is not sent out.
  // Reopening the job brings Share back. A link made before the close can
  // still be taken back, so a closed cover offers revoke and nothing else.
  if (closed) return <ClosedJobLinkRevokes projectId={projectId} links={clientLinks} />;

  return (
    <>
      <button
        type="button"
        onClick={() => setShowShare(true)}
        className="inline-flex items-center justify-center gap-2 border border-steel/80 px-3.5 py-2.5 font-[family-name:var(--font-heading)] text-[10px] font-semibold uppercase tracking-[0.22em] text-steel transition-colors hover:bg-steel hover:text-black"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3 w-3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7" />
          <polyline points="16 6 12 2 8 6" />
          <line x1="12" y1="2" x2="12" y2="15" />
        </svg>
        Share / Send
      </button>

      {showShare ? (
        <ShareBookPanel
          projectId={projectId}
          onClose={() => setShowShare(false)}
        />
      ) : null}
    </>
  );
}
