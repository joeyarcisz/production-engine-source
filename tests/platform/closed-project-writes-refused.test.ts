/**
 * A closed job's pages read; every write behind them refuses.
 *
 * The pages under app/app/production/projects/[id]/ render a closed job
 * (lib/project-utils getReadableProject) and hide their edit controls. Hiding a
 * control is only what a producer sees. This file holds the other half: the
 * route behind the control refuses a closed job on its own, so a request that
 * never rendered a page is stopped too. When the pages first opened up, most
 * of the write handlers behind them checked the tenant and nothing else, so a
 * closed job would have accepted a hold, a QC pass, a board edit or a new
 * treatment draft from anyone who sent one.
 *
 * Swept rather than listed: a new write route in these trees is held to the
 * rule without anyone remembering to add it here. A write that should stay
 * open on a closed job is named in EXEMPT with its reason.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** The API trees the read pages' controls write to. */
const WRITE_TREES = [
  "app/api/shoot",
  "app/api/traffic",
  "app/api/pre-pro",
  "app/api/production/tasks/boards",
  "app/api/production/projects/[id]/treatment",
  "app/api/production/projects/[id]/boards",
  "app/api/production/projects/[id]/members/[memberId]",
  "app/api/production/projects/[id]/locations",
  // A closed job's deliverables are its record too: the review space, its
  // client review links, uploads, notes, decisions and review rounds refuse,
  // as the delivery tree above already does. Revoking a review link stays
  // open (its PATCH with revoke: true), like every other link's revoke.
  "app/api/production/projects/[id]/deliverables",
  "app/api/finance/[projectId]/hot-cost-snapshots",
  // A closed job's Scope page opens its Bids brief, and the brief is that
  // job's record. Only the per-brief trees: creating a brief links no job.
  "app/api/scope-engine/briefs/[id]",
  "app/api/app/intake/[briefId]",
  // The client links a closed job's pages could still issue outside the share
  // factory: the Book, the budget and a shot plan, the sends that mint a call
  // sheet's, schedule's or estimate's link, and the estimate's client link.
  // Only these subtrees: the rest of each record's writes are held elsewhere.
  "app/api/production/projects/[id]/book",
  "app/api/production/projects/[id]/budget/share",
  "app/api/production/projects/[id]/cinematography/plans/[planId]/share",
  "app/api/production/callsheets/[id]/send",
  "app/api/production/shoot-day-schedules/[id]/send",
  "app/api/production/talent-callsheets/[id]/send",
  "app/api/estimates/[id]/send",
  "app/api/estimates/[id]/view-token",
];

/** `file METHOD` -> why that write stays open on a closed job. */
const EXEMPT: Record<string, string> = {
  "app/api/traffic/expiration-events/[id]/acknowledge/route.ts POST":
    "A rights expiry reminder outlives the job: usage windows keep running after close (lib/project-phase.ts OPEN_OR_CLOSED_PROJECT_WHERE).",
  "app/api/production/projects/[id]/boards/link-preview/route.ts POST":
    "Reads a URL's preview card; it writes nothing.",
  "app/api/production/tasks/boards/[projectId]/apply-template/route.ts POST":
    "Retired: answers 410 for every project and writes nothing.",
  "app/api/traffic/uploads/route.ts POST":
    "Signs a Blob upload token and writes no row; it names no project. The routes that save the uploaded URL (localizations, packages) refuse a closed job.",
  "app/api/scope-engine/briefs/[id]/promote/route.ts POST":
    "Writes nothing on a closed job: a brief linked to one answers 409 Already promoted with a link to its Book (tests/platform/brief-closed-project-writes.integration.test.ts). It writes only to re-link a brief whose job was moved to Deleted.",
  "app/api/scope-engine/briefs/[id]/share/route.ts DELETE":
    "Revoking a share link stays open on a closed job: it is how a producer cuts off a client after close. One rule for every link, in lib/share-route-handler.ts, whose POST refuses (tests/platform/share-link-closed-project.integration.test.ts).",
  "app/api/production/projects/[id]/treatment/[treatmentId]/view-token/route.ts DELETE":
    "Revokes the treatment's client link, which stays open on a closed job like every share link's revoke (lib/share-route-handler.ts). Minting one, the send route, refuses.",
  "app/api/production/projects/[id]/book/share/route.ts DELETE":
    "Revokes the Book's public link, which stays open on a closed job like every share link's revoke. The public page 404s while the job is closed, but the token survives, so reopening would serve it again. Its POST refuses (tests/platform/link-routes-closed-project.integration.test.ts).",
  "app/api/production/projects/[id]/budget/share/route.ts DELETE":
    "Revokes the budget's public link, which stays open on a closed job like every share link's revoke. Its POST refuses.",
  "app/api/production/projects/[id]/cinematography/plans/[planId]/share/route.ts DELETE":
    "Revokes the shot plan's public link, which stays open on a closed job like every share link's revoke. Its POST refuses.",
  "app/api/estimates/[id]/view-token/route.ts DELETE":
    "Revokes the estimate's client link, which stays open on a closed job like every share link's revoke. Minting one, its POST or the send route, refuses.",
};

/**
 * A route built by a factory (`export const POST = handlers.POST`) runs the
 * factory's handler, not a body in its own file, so the sweep reads that one.
 * Factory -> the file that defines it.
 */
const FACTORIES: Record<string, string> = {
  createShareHandlers: "lib/share-route-handler.ts",
};

const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * What counts as refusing a closed job: the 409 guard, or loading the owning
 * project through a lookup that reads a closed job as gone (404).
 */
const REFUSES_CLOSED =
  /refuseIfProjectClosed\(|refuseIfBriefProjectClosed\(|refuseIfLinkedProjectClosed\(|getActiveProject\(|project\.find(?:First|Unique)\(\{\s*where:\s*\{[^}]*deletedAt:\s*null/;

function routeFiles(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  let entries: string[];
  try {
    entries = readdirSync(abs);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const rel = path.join(dir, name);
    if (statSync(path.join(ROOT, rel)).isDirectory()) return routeFiles(rel);
    return name === "route.ts" ? [rel] : [];
  });
}

/**
 * The source a route's exported method runs: the named inner function it
 * wraps (`export const POST = withTenantRoute(POST_inner)`), or the exported
 * function itself. From its declaration to the next top-level declaration.
 */
function handlerSource(source: string, method: string): string | null {
  const wrapped = new RegExp(`export const ${method}\\s*=\\s*\\w+\\((\\w+)\\)`).exec(source);
  const name = wrapped?.[1] ?? method;
  const start = source.search(
    new RegExp(`(?:async )?function ${name}\\s*[<(]|const ${name}\\s*=`),
  );
  if (start === -1) {
    // An inline handler: `export const POST = withTenantRoute(async (...) => {`.
    const inline = source.search(new RegExp(`export const ${method}\\s*=`));
    if (inline === -1) return null;
    const rest = source.slice(inline + 1);
    const end = rest.search(/\nexport |\n(?:async )?function /);
    return end === -1 ? source.slice(inline) : source.slice(inline, inline + 1 + end);
  }
  const rest = source.slice(start + 1);
  const end = rest.search(/\n(?:export )?(?:async )?function |\nexport const |\nconst \w+\s*=\s*(?:async )?\(/);
  return end === -1 ? source.slice(start) : source.slice(start, start + 1 + end);
}

/**
 * The factory handler behind `export const POST = handlers.POST`: its nested
 * `async function POST(` up to the next sibling. Null for a route that is not
 * built by one of FACTORIES.
 */
function factoryHandlerSource(source: string, method: string): string | null {
  if (!new RegExp(`export const ${method}\\s*=\\s*\\w+\\.${method}\\s*;`).test(source)) return null;
  const factory = Object.keys(FACTORIES).find((name) => source.includes(`${name}(`));
  if (!factory) return null;
  const factorySource = readFileSync(path.join(ROOT, FACTORIES[factory]), "utf8");
  const start = factorySource.search(new RegExp(`\\n[ \\t]+async function ${method}\\(`));
  if (start === -1) return null;
  const rest = factorySource.slice(start + 1);
  const end = rest.search(/\n[ \t]+async function |\n[ \t]+return \{/);
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * A route that hands its write to a shared service (lib/services, the code the
 * app and /api/v1 both run) refuses a closed job inside that service, so the
 * sweep reads the service function too. Function -> the file that defines it.
 */
const SERVICES: Record<string, string> = {
  createDeliverable: "lib/services/deliverables.ts",
  updateDeliverable: "lib/services/deliverables.ts",
  createProject: "lib/services/projects.ts",
  updateProject: "lib/services/projects.ts",
};

/** The bodies of the shared service functions a handler calls. */
function serviceSources(body: string): string {
  return Object.entries(SERVICES)
    .filter(([name]) => new RegExp(`\\b${name}\\(`).test(body))
    .map(([name, file]) => {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      const start = source.search(new RegExp(`export async function ${name}\\(`));
      if (start === -1) return "";
      const rest = source.slice(start + 1);
      const end = rest.search(/\nexport /);
      return end === -1 ? source.slice(start) : source.slice(start, start + 1 + end);
    })
    .join("\n");
}

function exportedWrites(source: string): string[] {
  return WRITE_METHODS.filter((method) =>
    new RegExp(`export (?:const ${method}\\b|async function ${method}\\b|function ${method}\\b)`).test(source),
  );
}

test("the sweep reaches the routes it is meant to hold", () => {
  const files = WRITE_TREES.flatMap(routeFiles);
  // Each tree exists and has write routes, so a rename cannot empty the sweep.
  for (const tree of WRITE_TREES) {
    assert.ok(
      routeFiles(tree).some((file) => exportedWrites(readFileSync(path.join(ROOT, file), "utf8")).length > 0),
      `${tree} has no write routes; update WRITE_TREES if it moved`,
    );
  }
  assert.ok(files.length >= 40, `expected the full write surface, found ${files.length} route files`);
});

test("every write behind a closed job's read pages refuses it", () => {
  const unguarded: string[] = [];
  for (const file of WRITE_TREES.flatMap(routeFiles)) {
    const source = readFileSync(path.join(ROOT, file), "utf8");
    for (const method of exportedWrites(source)) {
      if (EXEMPT[`${file} ${method}`]) continue;
      const handler = factoryHandlerSource(source, method) ?? handlerSource(source, method);
      const body = handler === null ? null : `${handler}\n${serviceSources(handler)}`;
      if (!body || !REFUSES_CLOSED.test(body)) unguarded.push(`${file} ${method}`);
    }
  }
  assert.deepEqual(unguarded, [], "these writes accept a closed job");
});

test("every exemption names a real write", () => {
  for (const key of Object.keys(EXEMPT)) {
    const [file, method] = key.split(" ");
    const source = readFileSync(path.join(ROOT, file), "utf8");
    assert.ok(exportedWrites(source).includes(method as (typeof WRITE_METHODS)[number]), `${key} is stale`);
  }
});

test("the create form a closed job cannot use says so", () => {
  // Same sentence on the page and in the route, as with the other create forms
  // (tests/platform/closed-project-takes-no-new-work.test.ts).
  const page = readFileSync(
    path.join(ROOT, "app/app/production/projects/[id]/shoot/dprs/new/page.tsx"),
    "utf8",
  );
  const route = readFileSync(path.join(ROOT, "app/api/shoot/dprs/route.ts"), "utf8");
  assert.match(page, /<ClosedProjectNotice/);
  assert.match(page, /action="create a daily production report"/);
  assert.match(route, /refuseIfProjectClosed\([^)]*"create a daily production report"/);
});
