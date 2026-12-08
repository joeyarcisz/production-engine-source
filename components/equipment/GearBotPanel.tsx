"use client";

/**
 * GearBotPanel, the equipment specialist's chat surface.
 *
 * Thin wrapper around the shared `ProjectBotPanel`. Equipment-specific
 * config (quick prompts, endpoint, blurb, placeholder) lives here;
 * rendering and chat logic live in the shared panel.
 */
import ProjectBotPanel, {
  type ProjectBotQuickPrompt,
} from "@/components/admin/ProjectBotPanel";

interface GearBotPanelProps {
  projectId: string;
  /** Optional: parent re-fetch hook. Called after every assistant turn so
   *  EquipmentTab can refresh the equipment list after add/remove
   *  mutations. */
  onEquipmentMutated?: () => void;
}

const QUICK_PROMPTS: ProjectBotQuickPrompt[] = [
  {
    label: "Build gear package",
    prompt:
      "Build the best gear package for this project. Check our inventory, project holds/bookings, rental conflicts, outside rental-company sourcing, peer-owner research actions, and budget fit. Tell me what you can auto-add.",
  },
  {
    label: "Alexa Mini available?",
    prompt: "Do we have an Alexa Mini available right now?",
  },
  {
    label: "5-light interview cost?",
    prompt:
      "What is a typical 5-light interview package cost? Include gaffer kit and dimmer fees.",
  },
  {
    label: "Equipment status?",
    prompt:
      "Tell me where the project equipment list stands. What's already on it and what's missing for a typical commercial shoot?",
  },
];

export default function GearBotPanel({
  projectId,
  onEquipmentMutated,
}: GearBotPanelProps) {
  return (
    <ProjectBotPanel
      botName="GearBot"
      roleLabel="Equipment specialist"
      capabilityBlurb="The equipment specialist for this project. Build source-aware gear packages, check inventory and rental conflicts, find outside quote targets, test budget fit, and add or remove items."
      quickPrompts={QUICK_PROMPTS}
      apiEndpoint={`/api/admin/production/projects/${projectId}/equipment/assistant`}
      placeholder="Ask GearBot to build a package, source gaps, or add/remove equipment..."
      onMutated={onEquipmentMutated}
    />
  );
}
