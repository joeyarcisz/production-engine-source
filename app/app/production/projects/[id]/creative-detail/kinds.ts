/**
 * The creative detail views the Creative tab used to open as a DialogShell
 * drawer keyed by a `kind` discriminator. NAVIGATION_RULES.md is a zero
 * modals or drawers rule, so the drawer is now the routed page at
 * `/app/production/projects/[id]/creative-detail/[kind]`.
 *
 * One dynamic segment covers all seven views because the drawer was already
 * one component switching on `kind`: the field sets differ, the data source
 * (project references plus shot lists) does not. Seven near-identical page
 * files would duplicate that single fetch seven times.
 *
 * `script` has no inbound link, which matches the drawer it replaces: nothing
 * in the Creative tab ever opened the drawer with kind "script" either. The
 * SCRIPT-category reference attachments it lists are still addable from
 * Manage Creative, so the view is kept rather than dropped. The Script row on
 * the Creative tab points at the real Script model page, not here.
 */

export const CREATIVE_DETAIL_KINDS = [
  "script",
  "storyboard",
  "references",
  "moodboards",
  "shot_list",
  "notes",
  "client_feedback",
] as const;

export type CreativeDetailKind = (typeof CREATIVE_DETAIL_KINDS)[number];

export const CREATIVE_DETAIL_TITLES: Record<CreativeDetailKind, string> = {
  script: "Script",
  storyboard: "Storyboard",
  references: "Visual References",
  moodboards: "Moodboards",
  shot_list: "Shot List",
  notes: "Creative Notes",
  client_feedback: "Client Feedback",
};

export function isCreativeDetailKind(
  value: string | undefined | null,
): value is CreativeDetailKind {
  return (
    typeof value === "string" &&
    (CREATIVE_DETAIL_KINDS as readonly string[]).includes(value)
  );
}

export function creativeDetailHref(
  projectId: string,
  kind: CreativeDetailKind,
): string {
  return `/app/production/projects/${projectId}/creative-detail/${kind}`;
}

/** Where every creative detail view returns to. */
export function creativeTabHref(projectId: string): string {
  return `/app/production/projects/${projectId}?tab=creative`;
}
