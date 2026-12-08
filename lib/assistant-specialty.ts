/**
 * Which tools each specialist assistant gets.
 *
 * PE ships four project assistants: the producer, and one each on the Cast,
 * Crew and Equipment tabs, with their own panels and their own routes. The
 * specialty changed one sentence of the system prompt and nothing else. All
 * four received the identical 41 tools, including `send_email`,
 * `call_internal_api` and `add_budget_line_items` on the crew panel.
 *
 * Bounding the toolset is the entire reason specialists exist. The donor says
 * so where it builds them: five tools means the model picks the right one
 * almost every time, against thirty where it routinely misroutes. PE kept the
 * panels and dropped the mechanism, which leaves three tabs whose assistants
 * are the producer wearing a different sentence.
 *
 * This is a quality problem, not a security one. Every write and every send
 * returns a `__requiresApproval` proposal and executes nothing until a
 * producer clicks (see lib/assistant-approval-executors.ts, and
 * gatedProposal in lib/project-assistant-tools.ts, which is the only thing
 * that builds the shape the approval card and both decision routes read).
 * What it costs is
 * precision: a crew question answered with a budget write, or thirty
 * irrelevant tool descriptions eating the context that the roster needed.
 */

export type AssistantSpecialty = "producer" | "cast" | "crew" | "equipment";

/**
 * Tools every specialist needs regardless of tab: what this project is, what
 * is outstanding, what changed, and who the people are. A specialist that
 * cannot read the project it lives inside is not narrower, it is blind.
 */
const SHARED: readonly string[] = [
  "get_project_snapshot",
  "find_open_items",
  "get_recent_activity",
  "find_persons",
  "get_person_detail",
  "log_note",
  "create_task",
  "add_project_task",
];

/**
 * The producer keeps everything. It is the general assistant, and narrowing it
 * would remove the surface the other three are narrowed FROM.
 *
 * `null` rather than a list on purpose: a literal copy of every tool name here
 * would be a second list to keep in step with the builder, which is the exact
 * failure this file exists to end.
 */
const SPECIALTY_TOOLS: Record<AssistantSpecialty, readonly string[] | null> = {
  producer: null,

  cast: [
    ...SHARED,
    "find_talent",
    "find_similar_past_projects",
    "record_client_scope_response",
  ],

  crew: [
    ...SHARED,
    "check_crew_availability",
    "search_crew_directory",
    "add_crew_member",
    "update_crew_member",
    "remove_crew_member",
    "find_similar_past_projects",
    "create_schedule_day",
    "update_schedule_day",
  ],

  equipment: [
    ...SHARED,
    "add_equipment",
    "update_equipment",
    "remove_equipment",
    "inventory_lookup",
    "find_similar_past_projects",
  ],
};

/**
 * Keep only the tools this specialty is meant to hold.
 *
 * Names are filtered against what the builder actually returned, so a name
 * listed above that no longer exists silently drops instead of producing an
 * `undefined` entry the model would try to call. `assertSpecialtyToolsExist`
 * is what turns that silence into a test failure.
 */
export function selectSpecialtyTools<T extends Record<string, unknown>>(
  all: T,
  specialty: AssistantSpecialty,
): Partial<T> {
  const allowed = SPECIALTY_TOOLS[specialty];
  if (!allowed) return all;
  const selected: Partial<T> = {};
  for (const name of allowed) {
    if (name in all) selected[name as keyof T] = all[name as keyof T];
  }
  return selected;
}

/** Every name any specialty claims. Used by the test that checks they exist. */
export function specialtyToolNames(): string[] {
  return [
    ...new Set(
      Object.values(SPECIALTY_TOOLS)
        .filter((names): names is readonly string[] => names !== null)
        .flat(),
    ),
  ].sort();
}

/**
 * The names a specialty claims that the builder does not build.
 *
 * A specialty list is hand-written, so it can name a tool that was renamed or
 * removed. The old PROJECT_ASSISTANT_TOOL_NAMES showed how that ends: a
 * hand-kept list with no check tying it to the builder, asserted against by a
 * test that read the same list. This returns the drift instead of waiting for
 * someone to notice it.
 */
export function missingSpecialtyTools(available: readonly string[]): string[] {
  const have = new Set(available);
  return specialtyToolNames().filter((name) => !have.has(name));
}
