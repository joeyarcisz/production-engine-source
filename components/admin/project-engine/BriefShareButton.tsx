"use client";

import { useState } from "react";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";

export default function BriefShareButton({
  briefId,
  projectClosed = false,
}: {
  briefId: string;
  projectClosed?: boolean;
}) {
  const [showShare, setShowShare] = useState(false);

  return (
    <>
      <button
        onClick={() => setShowShare(true)}
        className="border border-card-border bg-card px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-black/5"
        title="Generate an internal review link to share this brief breakdown with teammates. Internal review only, not client-facing."
      >
        Share for Review
      </button>
      {showShare && (
        <ShareDocPanel
          apiPath={`/api/scope-engine/briefs/${briefId}/share`}
          docLabel="Brief Breakdown (Internal Review)"
          onClose={() => setShowShare(false)}
          projectClosed={projectClosed}
        />
      )}
    </>
  );
}
