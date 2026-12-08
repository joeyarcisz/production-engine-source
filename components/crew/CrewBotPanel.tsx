"use client";

/**
 * CrewBotPanel, the crew specialist's chat surface.
 *
 * Thin wrapper around the shared `ProjectBotPanel`. Crew-specific config
 * (quick prompts, endpoint, blurb, placeholder) lives here; rendering
 * and chat logic live in the shared panel.
 */
import ProjectBotPanel, {
  type ProjectBotQuickPrompt,
} from "@/components/admin/ProjectBotPanel";
import {
  PROJECT_TYPE_LABELS,
  type ProjectCrewMember,
  type ProjectDetail,
} from "@/lib/production-types";

interface CrewBotPanelProps {
  projectId: string;
  project: Pick<
    ProjectDetail,
    | "title"
    | "projectType"
    | "shootLocation"
    | "startDate"
    | "endDate"
    | "description"
    | "deliverableNotes"
  >;
  crew: ProjectCrewMember[];
  /** Optional: parent re-fetch hook. Called after every assistant turn so
   *  CrewTab can refresh the roster after add_crew_to_project /
   *  update_crew_status mutations. */
  onCrewMutated?: () => void;
}

export default function CrewBotPanel({
  projectId,
  project,
  crew,
  onCrewMutated,
}: CrewBotPanelProps) {
  const quickPrompts = buildCrewBotQuickPrompts(project, crew);

  return (
    <ProjectBotPanel
      botName="CrewBot"
      trademark
      roleLabel="Crew specialist"
      capabilityBlurb="The crew specialist for this project. Find crew, evaluate fit, suggest staffing order, and move crew through the booking pipeline."
      quickPrompts={quickPrompts}
      apiEndpoint={`/api/admin/production/projects/${projectId}/crew/assistant`}
      placeholder="Ask CrewBot to find crew, look up rules, or move someone in the roster..."
      onMutated={onCrewMutated}
    />
  );
}

function buildCrewBotQuickPrompts(
  project: CrewBotPanelProps["project"],
  crew: ProjectCrewMember[],
): ProjectBotQuickPrompt[] {
  const prompts: ProjectBotQuickPrompt[] = [];
  const projectContext = buildProjectContext(project);
  const hasProjectSpecificContext =
    Boolean(project.projectType) ||
    Boolean(project.shootLocation) ||
    Boolean(project.description) ||
    Boolean(project.deliverableNotes) ||
    crew.length > 0;

  if (!hasProjectSpecificContext) return prompts;

  const starterRoles = inferStarterRoles(project);
  const locationLabel = shortLocationLabel(project.shootLocation);
  const typeLabel = projectTypeLabel(project.projectType);

  if (crew.length > 0) {
    prompts.push({
      label: "Roster next moves",
      prompt: [
        `Review the current crew roster for "${project.title}".`,
        `Use this project context: ${projectContext}.`,
        "Tell me who is suggested, held, booked, paid, or missing, then give the next crew-status moves in booking order.",
      ].join(" "),
    });
  }

  if (project.shootLocation) {
    prompts.push({
      label: `Find ${locationLabel ? `${locationLabel} ` : ""}crew`,
      prompt: [
        `Find ${starterRoles.join(", ")} options in or near ${project.shootLocation} for "${project.title}".`,
        `Use this project context: ${projectContext}.`,
        "Return the strongest matches with day rates, source confidence, and why each person fits this project.",
      ].join(" "),
    });
  }

  if (typeLabel || project.description || project.deliverableNotes) {
    prompts.push({
      label: typeLabel ? `Staff ${typeLabel}` : "Staff first roles",
      prompt: [
        `Build the first crew-staffing order for "${project.title}".`,
        `Use this project context: ${projectContext}.`,
        "Stay in the crew lane: list the first roles to lock, what can stay suggested, and what needs a real roster search next.",
      ].join(" "),
    });
  }

  return prompts.slice(0, 3);
}

function buildProjectContext(project: CrewBotPanelProps["project"]) {
  const parts = [
    project.projectType ? `type=${projectTypeLabel(project.projectType)}` : null,
    project.shootLocation ? `location=${project.shootLocation}` : null,
    project.startDate ? `start=${project.startDate}` : null,
    project.endDate ? `end=${project.endDate}` : null,
    project.description ? `brief=${trimForPrompt(project.description, 120)}` : null,
    project.deliverableNotes
      ? `deliverables=${trimForPrompt(project.deliverableNotes, 100)}`
      : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join("; ") : "only the current project roster";
}

function projectTypeLabel(projectType: string | null) {
  if (!projectType) return null;
  return PROJECT_TYPE_LABELS[projectType] ?? titleize(projectType);
}

function shortLocationLabel(location: string | null) {
  if (!location) return null;
  const normalized = location.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  if (/fort worth/i.test(normalized)) return "Fort Worth";
  if (/dallas/i.test(normalized)) return "Dallas";
  if (/\bdfw\b/i.test(normalized)) return "DFW";
  const firstSegment = normalized.split(",")[0]?.trim();
  if (firstSegment && firstSegment.length <= 18) return firstSegment;
  return "local";
}

function inferStarterRoles(project: CrewBotPanelProps["project"]) {
  const text = [
    project.projectType,
    project.title,
    project.description,
    project.deliverableNotes,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(steadicam|gimbal|tracking|walk[-\s]?through|walk[-\s]?around|movement)\b/.test(text)) {
    return ["Steadicam or gimbal operator", "1st AC", "key grip"];
  }
  if (/\b(event|conference|summit|live)\b/.test(text)) {
    return ["camera operator", "sound mixer", "utility crew"];
  }
  if (/\b(documentary|docu|field)\b/.test(text)) {
    return ["DP or camera operator", "sound mixer", "field producer"];
  }
  if (/\b(interview|testimonial|corporate|training)\b/.test(text)) {
    return ["DP or camera operator", "gaffer", "sound mixer"];
  }
  if (/\b(product|tabletop|beauty)\b/.test(text)) {
    return ["DP", "gaffer", "1st AC"];
  }
  return ["DP", "gaffer", "1st AC"];
}

function trimForPrompt(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trim()}...`;
}

function titleize(value: string) {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
