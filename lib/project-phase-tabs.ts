import type { ProjectPhase } from "@prisma/client";

/**
 * The tab keys that exist on the Command view of a project. This is
 * the canonical set, every other reference (ProjectDetailClient, the
 * tab buttons, etc.) imports from here.
 */
export type CommandTab =
  | "command"
  | "overview"
  | "creative"
  | "locations"
  | "safety"
  | "crew"
  | "cast"
  | "travel"
  | "equipment"
  | "callsheets"
  | "shotlists"
  | "schedule"
  | "tasks"
  | "media"
  | "documents"
  | "files"
  | "budget"
  | "portal";

export const ALL_COMMAND_TABS: CommandTab[] = [
  "command",
  "overview",
  "creative",
  "locations",
  "safety",
  "crew",
  "cast",
  "travel",
  "equipment",
  "callsheets",
  "shotlists",
  "schedule",
  "tasks",
  "media",
  "documents",
  "files",
  "budget",
  "portal",
];

/**
 * Which tabs are relevant to each ProjectPhase. A producer opening a
 * project in `brief` phase doesn't need to see Call Sheets yet; a producer
 * on a `closed` project doesn't need Schedule. Filtering by phase drops
 * the Command view from a 16-tab slab to 5–15 depending on where the
 * project is, while Command remains the default operational truth surface.
 *
 * Tabs always-visible across phases: command, overview, documents, files, portal.
 * Everything else is gated on phase relevance.
 */
const PHASE_TABS: Record<ProjectPhase, CommandTab[]> = {
  brief: ["command", "overview", "creative", "cast", "documents", "files", "portal"],
  scope_bid: [
    "command",
    "overview",
    "creative",
    "cast",
    "budget",
    "documents",
    "files",
    "portal",
  ],
  awarded: [
    "command",
    "overview",
    "creative",
    "locations",
    "safety",
    "crew",
    "cast",
    "travel",
    "equipment",
    "tasks",
    "budget",
    "documents",
    "files",
    "portal",
  ],
  pre_pro: [
    "command",
    "overview",
    "creative",
    "locations",
    "safety",
    "crew",
    "cast",
    "travel",
    "equipment",
    "callsheets",
    "shotlists",
    "schedule",
    "tasks",
    "budget",
    "documents",
    "files",
    "portal",
  ],
  shoot: [...ALL_COMMAND_TABS],
  post: [
    "command",
    "overview",
    "creative",
    "crew",
    "cast",
    "shotlists",
    "media",
    "tasks",
    "budget",
    "documents",
    "files",
    "portal",
  ],
  wrap: [
    "command",
    "overview",
    "crew",
    "cast",
    "media",
    "tasks",
    "budget",
    "documents",
    "files",
    "portal",
  ],
  closed: ["command", "overview", "media", "documents", "files", "portal"],
};

/**
 * Returns the set of tabs visible for a given phase. When `showAll` is
 * true, returns every tab regardless of phase: producers who want the
 * classic 16-tab view opt in via the toggle.
 */
export function getVisibleTabs(
  phase: ProjectPhase,
  showAll: boolean,
): Set<CommandTab> {
  if (showAll) return new Set(ALL_COMMAND_TABS);
  return new Set(PHASE_TABS[phase]);
}
