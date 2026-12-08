"use client";

/**
 * CastBotPanel, the casting specialist's chat surface.
 *
 * Thin wrapper around the shared `ProjectBotPanel`. Cast-specific config
 * (quick prompts, endpoint, blurb, placeholder) lives here; rendering
 * and chat logic live in the shared panel.
 */
import ProjectBotPanel, {
  type ProjectBotQuickPrompt,
} from "@/components/admin/ProjectBotPanel";

interface CastBotPanelProps {
  projectId: string;
  /** Optional: parent re-fetch hook. Called after every assistant turn so
   *  CastTab can refresh the roster after add_cast_to_project /
   *  update_cast_status mutations. */
  onCastMutated?: () => void;
}

const QUICK_PROMPTS: ProjectBotQuickPrompt[] = [
  {
    label: "Find Texas hosts",
    prompt:
      "Find me Texas-based hosts/presenters with a reel on file. Quality score 60 or higher. Top 10.",
  },
  {
    label: "SAG day rate?",
    prompt:
      "What is the current SAG-AFTRA principal day rate for a national commercial?",
  },
  {
    label: "Cast status?",
    prompt:
      "Tell me where the current cast roster stands. What is booked vs. still open?",
  },
];

export default function CastBotPanel({
  projectId,
  onCastMutated,
}: CastBotPanelProps) {
  return (
    <ProjectBotPanel
      botName="CastBot"
      roleLabel="Casting specialist"
      capabilityBlurb="The casting specialist for this project. Find talent, evaluate fit, look up SAG rules, and move cast through the booking pipeline."
      quickPrompts={QUICK_PROMPTS}
      apiEndpoint={`/api/admin/production/projects/${projectId}/cast/assistant`}
      placeholder="Ask CastBot to find talent, look up rules, or move someone in the roster..."
      onMutated={onCastMutated}
    />
  );
}
