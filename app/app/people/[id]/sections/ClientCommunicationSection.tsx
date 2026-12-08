"use client";

import { useState } from "react";
import Link from "next/link";
import OpportunityFollowUpModal from "@/components/admin/OpportunityFollowUpModal";
import OpportunityMessageThread, {
  type ThreadMessage,
} from "@/components/admin/OpportunityMessageThread";
import StageTag from "@/components/admin/StageTag";

export interface ClientCommunicationOpportunity {
  id: string;
  title: string;
  stage: string;
  nextAction: string | null;
  updatedAt: string;
  messages: ThreadMessage[];
}

export default function ClientCommunicationSection({
  opportunities,
}: {
  opportunities: ClientCommunicationOpportunity[];
}) {
  const [draftOpportunityId, setDraftOpportunityId] = useState<string | null>(null);
  const draftOpportunity = opportunities.find((o) => o.id === draftOpportunityId);

  if (opportunities.length === 0) {
    return null;
  }

  return (
    <section
      id="client-communication"
      className="rounded border border-card-border bg-card/30 px-5 py-4 space-y-4 scroll-mt-24"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[11px] uppercase tracking-[0.22em] text-white font-[family-name:var(--font-heading)]">
            Client Communication
          </h2>
          <p className="mt-1 text-[12px] text-muted">
            Email about their deals. Drafts send from your company&apos;s email
            address, and replies land back here.
          </p>
        </div>
      </header>

      <div className="space-y-5">
        {opportunities.map((opportunity) => (
          <div
            key={opportunity.id}
            className="rounded border border-card-border bg-black/30 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/app/pipeline/${opportunity.id}`}
                    className="text-sm text-white hover:text-steel transition-colors"
                  >
                    {opportunity.title}
                  </Link>
                  <StageTag stage={opportunity.stage} type="opportunity" />
                </div>
                {opportunity.nextAction ? (
                  <p className="mt-1 text-[12px] text-chrome">
                    Next: {opportunity.nextAction}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setDraftOpportunityId(opportunity.id)}
                className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded-sm hover:bg-white font-[family-name:var(--font-heading)] transition-colors"
              >
                Draft Follow-Up
              </button>
            </div>

            <OpportunityMessageThread messages={opportunity.messages} />
          </div>
        ))}
      </div>

      {draftOpportunity ? (
        <OpportunityFollowUpModal
          opportunityId={draftOpportunity.id}
          open={draftOpportunityId !== null}
          onClose={() => setDraftOpportunityId(null)}
        />
      ) : null}
    </section>
  );
}
