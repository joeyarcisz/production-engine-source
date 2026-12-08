/**
 * The public half of the status-honesty contract.
 *
 * tests/platform/authenticated-status-honesty.test.ts bans `loading.tsx` under
 * app/app because a route-level Suspense boundary flushes the HTTP status line
 * before any page beneath it has run. Public routes were never swept, and the
 * same mechanism has a second, client-facing cost.
 *
 * Measured on a production build (Next 16.2.12, `next build && next start`,
 * seeded local Postgres, 2026-07-31), with app/portal/loading.tsx present:
 *
 *   GET /portal/download/definitely-not-a-real-token  ->  200
 *
 * The page calls notFound() for an unresolvable token. The 200 is the boundary
 * answering, not the page. The served body contains the streamed "Loading..."
 * fallback plus its hidden replacement, which is the exact React #418 shape:
 * hydration that reaches a streamed boundary while CSS chunks are still cold
 * throws, and a client opening a shared link right after a deploy gets a white
 * screen instead of the document.
 *
 * The second half is streaming metadata. Next serves it to every non-bot user
 * agent, so a page whose generateMetadata awaits a database read can have its
 * <title>/<meta> land in a late <body> chunk inside another Suspense boundary
 * whenever that read is slower than the shell flush. Same hydration race, plus
 * link unfurlers and scrapers that only parse <head> see no title at all.
 * `htmlLimitedBots: /.*` is the documented opt-out: metadata resolves before
 * the flush and the boundary never exists.
 *
 * Public pages that want a skeleton must use an in-page <Suspense> with the
 * existence-determining await ABOVE the boundary, the same pattern
 * lib/page-tenant.ts establishes for authenticated pages.
 */
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const APP_DIR = join(process.cwd(), "app");
const AUTHENTICATED_DIR = join(APP_DIR, "app");

function findLoadingFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (full === AUTHENTICATED_DIR) continue; // owned by authenticated-status-honesty
    if (entry.isDirectory()) findLoadingFiles(full, found);
    else if (/^loading\.(tsx|ts|jsx|js)$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("no loading.tsx on any public route: the boundary flushes a 200 before the page can 404", () => {
  const offenders = findLoadingFiles(APP_DIR).map((f) => relative(process.cwd(), f));
  assert.deepEqual(
    offenders,
    [],
    "These files put a Suspense boundary over a public, client-facing route. " +
      "A bad token answers HTTP 200 with a streamed fallback instead of a real " +
      "404, and hydration racing that boundary throws React #418, which the " +
      "client sees as a white screen:\n  " +
      offenders.join("\n  ") +
      "\nUse an in-page <Suspense> below the existence-determining await instead."
  );
});

test("the portal download route still 404s in code, so only the boundary could have hidden it", () => {
  const source = readFileSync(
    join(APP_DIR, "portal", "download", "[token]", "page.tsx"),
    "utf8"
  );
  assert.match(
    source,
    /if \(!file\) notFound\(\);/,
    "The download page must notFound() on an unresolvable token; the status test above is meaningless otherwise."
  );
});

test("next.config.ts serves blocking metadata to every user agent", () => {
  const source = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  assert.match(
    source,
    /htmlLimitedBots:\s*\/\.\*\//,
    "Without htmlLimitedBots: /.*/ Next streams metadata to browsers, so a " +
      "public page whose generateMetadata awaits the database can ship its " +
      "<title> into the body inside a Suspense boundary. That is the React " +
      "#418 race, and it also leaves shared links with no unfurl title."
  );
});

test("the exposed page class is real: these public pages await inside generateMetadata", () => {
  const exposed = [
    "app/e/[token]/page.tsx",
    "app/crew-profile/[slug]/page.tsx",
    "app/production-resources/[slug]/page.tsx",
  ];
  for (const rel of exposed) {
    const full = join(process.cwd(), rel);
    assert.ok(existsSync(full), `${rel} is missing; update this list.`);
    const source = readFileSync(full, "utf8");
    const start = source.indexOf("export async function generateMetadata");
    assert.notEqual(start, -1, `${rel} should declare an async generateMetadata.`);
    const body = source.slice(start, start + 1500);
    assert.match(
      body,
      /await /,
      `${rel} awaits inside generateMetadata. That is the page class blocking metadata protects; if the await is gone, revisit next.config.ts.`
    );
  }
});
