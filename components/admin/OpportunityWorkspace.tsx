"use client";

import { useState } from "react";
import type { OpportunityIntelligence } from "@/lib/opportunity-intelligence";
import type { OpportunityStrategy } from "@/lib/opportunity-ai";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import OpportunityIntelligencePanel, {
  type PanelStrategy,
} from "@/components/admin/OpportunityIntelligencePanel";
import OpportunityFollowUpModal from "@/components/admin/OpportunityFollowUpModal";
import OpportunityMessageThread, {
  type ThreadMessage,
} from "@/components/admin/OpportunityMessageThread";

interface Props {
  opportunityId: string;
  baseline: OpportunityIntelligence;
  strategy: PanelStrategy | null;
  messages: ThreadMessage[];
}

export default function OpportunityWorkspace({
  opportunityId,
  baseline,
  strategy: initialStrategy,
  messages,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [strategy, setStrategy] = useState<PanelStrategy | null>(initialStrategy);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The strategy is held in client state rather than pulled through
  // router.refresh(). A refresh is what the old button did, and because the
  // page recomputes the same deterministic panel from unchanged data, the
  // producer saw nothing move. Setting the result directly is what makes the
  // click visibly do something.
  async function suggestNextMove() {
    setError(null);
    setSuggesting(true);
    try {
      const res = await fetch(`/api/people/opportunities/${opportunityId}/strategy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The strategy could not be generated. Try again."),
        );
      }
      const data = (await res.json()) as { runId: string; output: OpportunityStrategy };
      setStrategy({
        runId: data.runId,
        strategy: data.output,
        createdAt: new Date().toISOString(),
        producerAction: null,
      });
    } catch (err) {
      setError(
        displayErrorMessage(err, "The strategy could not be generated. Try again."),
      );
    } finally {
      setSuggesting(false);
    }
  }

  // Optimistic, but not silent. A rating that fails to save is a rating the
  // next strategy run will not see, so the producer has to know it did not
  // land: the mark is rolled back and the panel says why.
  async function rateStrategy(action: "accepted" | "rejected") {
    if (!strategy) return;
    const previous = strategy.producerAction;
    setError(null);
    setStrategy({ ...strategy, producerAction: action });
    try {
      const res = await fetch(
        `/api/people/opportunities/${opportunityId}/assistant-runs/${strategy.runId}/feedback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "That rating could not be saved. Try again."),
        );
      }
    } catch (err) {
      setStrategy((current) =>
        current ? { ...current, producerAction: previous } : current,
      );
      setError(displayErrorMessage(err, "That rating could not be saved. Try again."));
    }
  }

  return (
    <>
      <OpportunityIntelligencePanel
        baseline={baseline}
        strategy={strategy}
        suggesting={suggesting}
        error={error}
        onSuggestNextMove={suggestNextMove}
        onRate={rateStrategy}
        onDraftFollowUp={() => setModalOpen(true)}
      />
      <OpportunityMessageThread messages={messages} />
      <OpportunityFollowUpModal
        opportunityId={opportunityId}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
