/**
 * Copy for the "pick a project first" strip on the Projects list.
 *
 * Four creation routes (`callsheets/new`, `shotlists/new`, `schedule/new`,
 * `talent-callsheets/new`) forward a `?projectId=` deep link into the
 * project-scoped creation page, because old bookmarks and emails depend on
 * that. With no `projectId` there is nothing to forward to, and they would land
 * the producer on the Projects list with no explanation, which reads as a
 * broken button. They redirect with `?pick=<key>` instead, and this map turns
 * that into one line saying what to do next.
 *
 * Keys are short and stable because they appear in URLs.
 */
export const PROJECT_PICK_PROMPTS: Record<string, string> = {
  callsheet: "Pick a project to add a call sheet to.",
  shotlist: "Pick a project to add a shot list to.",
  "shoot-day": "Pick a project to add a shoot day to.",
  "talent-callsheet": "Pick a project to add a talent call sheet to.",
};

export function projectPickPrompt(key: string | undefined): string | null {
  if (!key) return null;
  return PROJECT_PICK_PROMPTS[key] ?? null;
}
