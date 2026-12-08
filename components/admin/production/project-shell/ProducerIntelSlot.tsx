"use client";

/**
 * Intel slot for the project shell.
 *
 * Renders the always-visible Assistant Producer prompt input directly
 * below the sticky project header. Earlier iterations buried the
 * assistant behind a curated-suggestion dropdown; this surface keeps
 * it in front of the producer.
 *
 * The prompt input is wired to the per-project streaming chat endpoint
 * via @ai-sdk/react useChat. The slot owns no state of its own; all chat
 * state lives inside ProjectAssistantPromptBar.
 */

import ProjectAssistantPromptBar from "@/components/admin/production/project-shell/ProjectAssistantPromptBar";

interface ProducerIntelSlotProps {
  projectId: string;
}

export default function ProducerIntelSlot({ projectId }: ProducerIntelSlotProps) {
  return <ProjectAssistantPromptBar projectId={projectId} />;
}
