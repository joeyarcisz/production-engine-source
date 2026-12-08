import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildRobots } from "../../app/robots";

/**
 * robots.txt has allowed `/blog/` unconditionally since that surface existed,
 * on the reasoning that a workspace's own pages were never the marketing
 * gate's business. app/sitemap.ts never learned about it, so a workspace's
 * blog could be crawlable and unannounced.
 */

/** Comments strip out first: prose about a forbidden symbol is not a use. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

const SOURCE = code("lib/public-sitemap.ts");
const ROUTE = code("app/sitemap.ts");

test("the paths the sitemap will emit are paths robots.txt allows", () => {
  const robots = buildRobots();
  const rules = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
  const allow = ([] as string[]).concat(rules?.allow ?? []);
  // /blog/ is allowed in both arms, gated or not, which is what makes
  // publishing a tenant URL here honest rather than a contradiction.
  assert.ok(allow.includes("/blog/"), "/blog/ must stay allowed");
});

test("no workspace's content is read outside its own scope", () => {
  // Tenant is a root model, so enumerating workspaces is the same pre-tenant
  // read every public route already does. Everything after is per workspace.
  assert.doesNotMatch(SOURCE, /prismaUnsafe/);
  assert.match(SOURCE, /withTenant\(\{ tenantId: tenant\.id \}/);
  const enumerated = SOURCE.indexOf("prisma.tenant.findMany");
  const scoped = SOURCE.indexOf("withTenant({ tenantId: tenant.id }");
  assert.ok(enumerated > 0 && enumerated < scoped);
  // The only unscoped model read is Tenant itself.
  const rootReads = [...SOURCE.matchAll(/prisma\.(\w+)\.find/g)].map((m) => m[1]);
  assert.deepEqual(rootReads, ["tenant", "blogPost"]);
});

test("only what a workspace published is announced", () => {
  // The same published check the blog reads. A sitemap with its own
  // definition of published would eventually announce a page the site
  // itself 404s.
  assert.match(SOURCE, /draft: false, deletedAt: null/);
});

test("a workspace that published nothing contributes no URLs", () => {
  // Not even an index page. A sitemap entry for an empty blog is an
  // invitation to a page with nothing on it.
  assert.match(SOURCE, /if \(scoped\.posts\.length > 0\)/);
});

test("a workspace PE will not serve is not offered to a crawler", () => {
  assert.match(SOURCE, /status: \{ notIn: \["SUSPENDED", "CANCELED"\] \}/);
});

test("one workspace cannot crowd out the rest", () => {
  assert.match(SOURCE, /const MAX_URLS_PER_TENANT = 2_000/);
  assert.equal(SOURCE.match(/take: MAX_URLS_PER_TENANT/g)?.length, 1);
});

test("the marketing sitemap survives a failure in the tenant half", () => {
  // A customer's content failing to load must not take the whole file down;
  // an empty sitemap.xml is worse than a partial one.
  assert.match(ROUTE, /catch \(error\)/);
  assert.match(ROUTE, /return marketing;/);
  assert.match(ROUTE, /logError\(\{ route: "sitemap\.xml"/);
});

test("the sitemap is not frozen at deploy time", () => {
  // Built once, it would announce whatever a workspace had published the last
  // time PE shipped, which is the wrong clock for pages a customer publishes.
  assert.match(ROUTE, /export const revalidate = 3600/);
});

test("the static marketing sitemap is still callable on its own", () => {
  // tests/platform/sitemap-agrees-with-robots.test.ts reads it synchronously,
  // and that test is what keeps the two files from contradicting each other.
  assert.match(ROUTE, /export function buildSitemap\(\): MetadataRoute\.Sitemap/);
});
