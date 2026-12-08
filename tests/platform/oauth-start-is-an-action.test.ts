/**
 * Starting an OAuth flow is an action, not a destination.
 *
 * next/link prefetches its href, so a <Link> pointed at
 * /api/admin/integrations/mcp/x/oauth/start ran the OAuth start handler
 * simply by rendering the blog page. That handler mints and sets the state,
 * tenant and PKCE cookies, so a stray prefetch also rotated the state cookie
 * out from under a flow the producer had already begun, the callback then
 * fails its state check.
 *
 * The guard is deliberately broader than the one component: no client
 * component may point a next/link at an API route.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const COMPONENTS_DIR = new URL("../../components/", import.meta.url).pathname;

async function tsxFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return tsxFiles(full);
      return entry.name.endsWith(".tsx") ? [full] : [];
    }),
  );
  return files.flat();
}

test("the Connect X control is a button, not a prefetchable link", async () => {
  const source = await readFile(
    new URL("../../components/admin/BlogManager.tsx", import.meta.url),
    "utf8",
  );

  assert.ok(
    !/<Link[^>]*href=["'][^"']*\/api\//.test(source),
    "a next/link to an API route is invoked by prefetch on render",
  );
  assert.match(
    source,
    /onClick=\{\(\) => \{\s*window\.location\.href = "\/api\/admin\/integrations\/mcp\/x\/oauth\/start";/,
    "Connect X must navigate only on click",
  );
});

test("no component points a next/link at an API route", async () => {
  const offenders: string[] = [];

  for (const file of await tsxFiles(COMPONENTS_DIR)) {
    const source = await readFile(file, "utf8");
    if (!/from ["']next\/link["']/.test(source)) continue;
    for (const match of source.matchAll(/<Link\b[^>]*?href=\{?["'`]([^"'`]+)/g)) {
      if (match[1].startsWith("/api/")) {
        offenders.push(`${path.relative(COMPONENTS_DIR, file)} -> ${match[1]}`);
      }
    }
  }

  assert.deepEqual(offenders, [], `next/link prefetches these API routes: ${offenders.join(", ")}`);
});
