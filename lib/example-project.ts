import type { Prisma } from "@prisma/client";

/**
 * The id prefix every guided-example row carries, in every tenant.
 *
 * Real rows get a cuid from `@default(cuid())`, which can never start with
 * this string, so the prefix is a safe classifier and not a name heuristic.
 */
export const EXAMPLE_ID_PREFIX = "pe-example-";

/** The key the walkthrough project itself is built from. */
export const EXAMPLE_PROJECT_KEY = "project-walkthrough";

/**
 * The ORIGINAL, un-namespaced walkthrough id.
 *
 * Kept because one tenant in the production database still holds it, the
 * owner's demo workspace, seeded before the fixture was made per-tenant. It is
 * no longer the id every tenant's example has, and code must not assume it is.
 */
export const EXAMPLE_PROJECT_ID = `${EXAMPLE_ID_PREFIX}${EXAMPLE_PROJECT_KEY}`;
export const EXAMPLE_PROJECT_TITLE = "Northstar Launch Film: Guided Example";
export const EXAMPLE_PROJECT_PO_NUMBER = "DEMO-001";

/**
 * Deterministic primary key for one guided-example row.
 *
 * `namespace` is the empty string for the tenant that owns the original
 * fixture, and the tenant's id for everybody else. Deterministic on purpose:
 * lib/example-project-seed.ts upserts on these keys, so re-running it repairs
 * a partial seed instead of duplicating one.
 */
export function exampleRecordId(namespace: string, key: string): string {
  return namespace
    ? `${EXAMPLE_ID_PREFIX}${namespace}-${key}`
    : `${EXAMPLE_ID_PREFIX}${key}`;
}

/**
 * True for ANY guided-example row id, on any model, in any tenant.
 *
 * The seeder gives every row it writes a deterministic `pe-example-` key
 * (lib/example-project-seed.ts), and a real row's `@default(cuid())` can never
 * produce that prefix. So one string test classifies a Person, a CallSheet, a
 * Deliverable and a Project alike, and no surface has to invent a second rule
 * from names, notes, or dates.
 *
 * Accepts null/undefined so a list row with an optional id does not need a
 * guard at every call site.
 */
export function isExampleRecordId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(EXAMPLE_ID_PREFIX);
}

/**
 * True for any guided-example row id, in any tenant.
 *
 * This used to be `projectId === EXAMPLE_PROJECT_ID`, which was only ever true
 * for one project in the whole database. The guided-tour route gates on this
 * function, so under the old rule every per-tenant example would 404.
 */
export function isExampleProject(projectId: string): boolean {
  return isExampleRecordId(projectId);
}

/**
 * A project this workspace can see but must not COUNT.
 *
 * Example and audit-fixture projects are retained for training and workflow QA.
 * They are not sold work and must never enter live billing or cash reporting.
 * Ported in substance from GLM Admin lib/synthetic-projects.ts (donor commit
 * feeb1fd3).
 *
 * The rule started as a literal `name.startsWith("[EXAMPLE]")` test in
 * lib/backlog-ar.ts. The seeded walkthrough project is titled "Northstar Launch
 * Film: Guided Example", so that test never matched and the fixture's $162,000
 * contracted base and $81,000 paid invoice were reported as live money on every
 * tenant. The fix added the seeder's stable id, and kept a widened
 * bracketed-name regex alongside it so hand-made `[QA] ...` and `[UX-AUDIT]
 * ...` fixtures could not leak either.
 *
 * THE NAME HALF IS NOW GONE, and this is what replaced it. Guessing from a
 * name is a false positive on REAL MONEY: a producer who names a live job
 * "[HOLD] Acme Spot", an ordinary thing to write on a job that is pencilled
 * in, had that job's contract value silently dropped from their own backlog,
 * AR, payables and invoice tiles. Wrongly counting a fixture inflates a number
 * the producer can see and argue with; wrongly EXCLUDING real work removes
 * money from their business with nothing on screen to dispute. The second is
 * the worse error, and a heuristic can only be tuned between the two.
 *
 * `Project.isExample` is set by lib/example-project-seed.ts and by nothing
 * else. Migration 20260819000000 backfilled it from exactly the old rule: the
 * seeded id, plus the bracketed names that existed at the time, so no row
 * changed classification on deploy, and the name is never consulted again.
 *
 * The id test survives as a second key on the seeded walkthrough, so it stays a
 * fixture even if the column is somehow cleared, and so callers that have an id
 * but no row still classify it correctly. It keys on the `pe-example-` PREFIX
 * rather than one literal id, because the fixture is now seeded per tenant with
 * a namespaced key.
 *
 * `isExample` is optional here on purpose: a caller that selected only
 * `{ id }` gets the id rule and a correct answer for the seeded project, rather
 * than a type error at a call site that never needed the column.
 */
export interface ExampleProjectRef {
  id: string;
  isExample?: boolean | null;
}

export function isSyntheticMoneyProject(project: ExampleProjectRef): boolean {
  return project.isExample === true || isExampleProject(project.id);
}

/**
 * The fictional client logos the four example projects ship with
 * (public/example-project/logos). An example that showed "No Logo" taught a new
 * producer that the slot was optional decoration; a filled one shows where a
 * client's mark lands on call sheets and the production book.
 */
/** Why a QuickBooks push skips an example record. */
export const EXAMPLE_NOT_SYNCED = "Example records are fictional and are never sent to QuickBooks.";

export const EXAMPLE_CLIENT_LOGOS = {
  northstar: "/example-project/logos/northstar-home-energy.svg",
  harborPine: "/example-project/logos/harbor-and-pine-coffee.svg",
  ridgeline: "/example-project/logos/ridgeline-outdoor.svg",
  mesquiteMain: "/example-project/logos/mesquite-and-main-hardware.svg",
} as const;

/**
 * Prisma `where` fragment that drops example fixtures from a Project query.
 *
 * Both keys, for the same reason `isSyntheticMoneyProject` keeps both: the
 * column is the rule, and the id prefix is the backstop on the fixture that
 * ships to every tenant. Safe to keep alongside a row-level
 * `isSyntheticMoneyProject` guard; they agree by construction.
 */
export const EXCLUDE_EXAMPLE_PROJECT_WHERE = {
  isExample: false,
  id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
} as const;

/**
 * The exact complement of {@link EXCLUDE_EXAMPLE_PROJECT_WHERE}: the example
 * fixtures alone. A tile that leaves the examples out uses this to say how
 * many it left out, so a zero above a list of example rows reads as "none of
 * yours yet", not as a count that disagrees with the list. `isExample` is not
 * nullable, so the two filters split every project with nothing left over.
 *
 * It carries an `OR`, so combine it under `AND` with any other project filter
 * that has its own `OR` (OPEN_OR_CLOSED_PROJECT_WHERE does); a spread would
 * overwrite one with the other.
 */
export const ONLY_EXAMPLE_PROJECT_WHERE = {
  OR: [{ isExample: true }, { id: { startsWith: EXAMPLE_ID_PREFIX } }],
} satisfies Prisma.ProjectWhereInput;

/**
 * The label every finance surface uses for a row it is showing but not
 * counting. One string so the tag cannot drift into "Demo" on one page and
 * "Sample" on the next.
 */
export const EXAMPLE_ROW_LABEL = "Example";

/**
 * What the marker says when a producer hovers it, and what the removal screen
 * repeats. One string so the explanation cannot drift from page to page.
 *
 * It has to answer the only question the word "Example" raises: who put this
 * here, and how do I get rid of it. A marker that says "Example" and nothing
 * else reads like a status somebody set.
 */
export const EXAMPLE_ROW_HINT =
  "Production Engine seeded this record as part of the guided example. Remove the guided example from System, Workspace when you are done with it.";

/** Where a producer goes to delete the whole guided example. */
export const EXAMPLE_REMOVAL_HREF = "/app/system/workspace#guided-example";

/**
 * The muted line under a header tile that left example rows out, or null when
 * it left none out: "+3 example" under a count, "+$9,890 example" under a
 * money total.
 *
 * Every count and money tile drops the example jobs (SYNTHETIC_MONEY_RULE
 * below), while the lists under the tiles keep them. Without this line a new
 * workspace reads "Open: 0" or "Owed: $0" directly above a list of example
 * orders and unpaid bills, and the tile looks broken. The big number still
 * counts only the producer's own work; this line only says what it left out.
 *
 * `amount` is the raw count or cents, so a zero says nothing; `formatted` is
 * that amount in the same format as the tile's own number.
 */
export function exampleTileNote(amount: number, formatted: string): string | null {
  if (!(amount > 0)) return null;
  return `+${formatted} ${EXAMPLE_ROW_LABEL.toLowerCase()}`;
}

/** The hover text on {@link exampleTileNote}'s line. */
export const EXAMPLE_TILE_NOTE_HINT =
  "Rows from the example jobs. The number above counts only your own jobs.";

/**
 * The sentence an empty "Needs attention" queue adds when the example jobs
 * would have put something in it, or null when they would not.
 *
 * The queue counts the producer's own work only, so in a new workspace it reads
 * "nothing falls due in the next 14 days" directly above a list of example
 * bills due next week. This names what the check left out instead.
 */
export function exampleLeftOutDetail(
  parts: ReadonlyArray<{ count: number; one: string; many: string }>,
): string | null {
  const phrases = parts
    .filter((part) => part.count > 0)
    .map((part) => `${part.count} ${part.count === 1 ? part.one : part.many}`);
  if (phrases.length === 0) return null;
  const list =
    phrases.length === 1
      ? phrases[0]
      : `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
  return `The example jobs are left out of this check: ${list}. They are listed below.`;
}

/**
 * The split this product applies, everywhere, to fixture money.
 *
 * A MONEY AGGREGATE excludes it. A total, a tile, a "you owe N" count, an
 * attention item: each of those is a claim about the producer's business, and
 * a seeded fixture is not their business.
 *
 * A ROW LIST keeps it and tags it {@link EXAMPLE_ROW_LABEL}. This is where PE
 * departs from donor commit feeb1fd3, and the reason is the twin's situation
 * rather than a disagreement about correctness. GLM Admin is one company's
 * system, where a fixture is clutter someone added by hand. PE ships the
 * example project to EVERY tenant automatically, as the guided walkthrough. A
 * financials page that hides those rows shows a brand-new tenant nothing at
 * all, and teaches the walkthrough's own money step by omitting it.
 *
 * Tagging rather than hiding is also what keeps a misclassification arguable: a
 * row wrongly classified is a row the producer can still SEE, carrying a
 * visible tag they can dispute. Nothing leaves their financials silently. That
 * mattered most while the classifier guessed from a project's name; it is still
 * the right shape now that it reads a column.
 *
 * `isSyntheticMoneyProject` decides; this constant records why both halves
 * exist and why they have to move together.
 */
export const SYNTHETIC_MONEY_RULE =
  "Money aggregates exclude example projects; row lists keep them and tag them.";

/**
 * Amount-summing helper that states the rule in its own signature: pass the
 * project each amount hangs off, and fixture money cannot reach the total by
 * accident. `null` project means unassigned, which is real money owed and is
 * COUNTED: a bill with no project attached is exactly the row that goes
 * missing unnoticed under a bare relation filter.
 */
export function sumRealProjectCents<T>(
  rows: readonly T[],
  project: (row: T) => ExampleProjectRef | null | undefined,
  cents: (row: T) => number,
): number {
  let total = 0;
  for (const row of rows) {
    const p = project(row);
    if (p && isSyntheticMoneyProject(p)) continue;
    total += cents(row);
  }
  return total;
}

/** Rows in `rows` that belong to a fixture project. */
export function countSyntheticRows<T>(
  rows: readonly T[],
  project: (row: T) => ExampleProjectRef | null | undefined,
): number {
  let count = 0;
  for (const row of rows) {
    const p = project(row);
    if (p && isSyntheticMoneyProject(p)) count += 1;
  }
  return count;
}

/**
 * Row `meta` text for a finance list, with the example tag appended when the
 * row is a fixture. Keeps the tag identical across four different table
 * components that do not share a row type.
 */
export function withExampleTag(
  meta: string,
  project: ExampleProjectRef | null | undefined,
): string {
  return project && isSyntheticMoneyProject(project)
    ? `${meta} / ${EXAMPLE_ROW_LABEL}`
    : meta;
}

/**
 * Link to one tenant's guided example.
 *
 * Takes the project id rather than closing over a constant. The previous
 * signature built a URL from the single hardcoded id, so it resolved for
 * exactly one workspace and 404'd for every other one, a helper shaped like a
 * safe default that was wrong for almost every caller. It had none; now
 * lib/onboarding-contract.ts is the caller, so the onboarding step and this
 * helper cannot drift apart.
 */
export function exampleProjectHref(projectId: string, path = "guide"): string {
  return `/app/production/projects/${projectId}/${path}`;
}
