/**
 * The binder's dividers: the project sections that open a page of their own,
 * grouped by phase, and which divider is open for a given URL. Kept apart
 * from ProjectBinder.tsx so it has no client or CSS imports.
 */

export type PhaseId = "brief" | "prep" | "shoot" | "post" | "wrap";
/**
 * `path` sends a divider to a sub-page of its own instead of a `?tab=` section.
 * Today has no section on the project page: `?tab=command` falls back to the
 * phase's first section (Call Sheets on a shoot), so its divider opens the
 * Shoot page, which SUBPAGE_TAB maps back to it.
 */
export type Section = { tab: string; label: string; code: string; path?: string };
export type Phase = { id: PhaseId; name: string; items: Section[] };

// Only sections that open a page of their own. Tab ids are ProjectDetailClient's.
export const BINDER_PHASES: Phase[] = [
  { id: "brief", name: "Brief", items: [
    { tab: "creative", label: "Creative", code: "CRE" },
    { tab: "overview", label: "Scope", code: "SCP" },
  ] },
  { id: "prep", name: "Prep", items: [
    { tab: "schedule", label: "Schedule", code: "SCH" },
    { tab: "crew", label: "Crew", code: "CRW" },
    { tab: "travel", label: "Travel", code: "TRV" },
    { tab: "locations", label: "Locations", code: "LOC" },
    { tab: "equipment", label: "Equipment", code: "EQP" },
    { tab: "safety", label: "Safety", code: "SAF" },
    { tab: "callsheets", label: "Call Sheets", code: "CAL" },
    { tab: "budget", label: "Budget", code: "BUD" },
  ] },
  { id: "shoot", name: "Shoot", items: [{ tab: "command", label: "Today", code: "DAY", path: "shoot" }] },
  { id: "post", name: "Post", items: [
    { tab: "media", label: "Post", code: "PST" },
    { tab: "portal", label: "Client Review", code: "REV" },
  ] },
  { id: "wrap", name: "Wrap", items: [
    { tab: "files", label: "Files", code: "FIL" },
    { tab: "documents", label: "Documents", code: "DOC" },
    { tab: "tasks", label: "Notes", code: "NTS" },
  ] },
];

export const SECTION_NUMBER = new Map(
  BINDER_PHASES.flatMap((p) => p.items).map((s, i) => [s.tab, i + 1] as const),
);

// Project sub-pages that belong to a divider, keyed by their first path segment.
export const SUBPAGE_TAB: Record<string, string> = {
  "creative-detail": "creative",
  "creative-notes": "creative",
  treatment: "creative",
  storyboard: "creative",
  "visual-references": "creative",
  scope: "overview",
  schedule: "schedule",
  "shoot-day-schedules": "schedule",
  locations: "locations",
  callsheets: "callsheets",
  "talent-callsheets": "callsheets",
  budget: "budget",
  "change-orders": "budget",
  shoot: "command",
  review: "portal",
  tasks: "tasks",
};

/** Where a divider opens: its sub-page if it has one, else its `?tab=` section. */
export function binderHref(projectId: string, section: Section): string {
  const root = `/app/production/projects/${projectId}`;
  return section.path ? `${root}/${section.path}` : `${root}?tab=${section.tab}`;
}

/** Which divider is open, from `?tab=` on the project page or a sub-page's path. */
export function binderActiveTab(projectId: string, pathname: string, tabParam: string | null): string | null {
  const root = `/app/production/projects/${projectId}`;
  if (pathname === root) return tabParam ?? "overview";
  if (!pathname.startsWith(`${root}/`)) return null;
  const segment = pathname.slice(root.length + 1).split("/")[0];
  return SUBPAGE_TAB[segment] ?? null;
}
