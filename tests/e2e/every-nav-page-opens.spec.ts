/**
 * Every page a producer can reach without an id actually opens.
 *
 * The product has 100+ authenticated pages with no route parameter: everything
 * the nav points at, every "new" form, every roll-up. Nothing checked that they
 * come up. authenticated-status-codes.spec.ts proves the status LINE is honest,
 * which is the mechanism, and it exercises one real page. golden-path and
 * paid-beta walk a journey, which is depth. This is the breadth: a page that
 * throws on an empty workspace, a page whose section grant contradicts its own
 * nav entry, a page that a shared component broke three merges ago and nobody
 * opened since. A producer finds those by clicking, one at a time, in
 * production.
 *
 * THE LIST IS READ OFF DISK, not typed here. A page added next month joins this
 * contract without anyone remembering to add it, which is the only version of
 * this test that stays true.
 *
 * A 200 alone would prove nothing: a sign-in redirect is a 200, and so is a
 * shell with an empty body. Each page also has to carry the authenticated
 * chrome and still be under /app when it settles.
 *
 * Desktop only, through the mobile project's testIgnore in
 * playwright.config.mjs rather than a runtime skip. The mobile project covers
 * the same routes through the same server, and doubling a hundred navigations
 * to prove the same server-side render is the kind of runtime cost that gets a
 * suite disabled. A skip would have had to justify itself to
 * scripts/assert-e2e-honest.mjs, and rightly: "this test does not apply to
 * this project" is a config fact, not a reason to stop mid-run.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { requireEnv, signIn, skipUnless } from "./helpers/env";

/**
 * Routes deliberately outside the contract, each for a stated reason. A route
 * only belongs here when opening it is not what the product asks a producer to
 * do; "it is failing" is not a reason.
 */
const EXCLUDED = new Map<string, string>([
  [
    "/app/system/status-probe",
    "Exists to throw. It is the instrument authenticated-status-codes.spec.ts " +
      "measures with, and PE_STATUS_PROBE is on for this server.",
  ],
  [
    "/app/_design-preview/project-shell",
    "A design scratch surface, not a destination. Nothing links to it.",
  ],
]);

/**
 * The platform owner's own console pages, which live under /app but are not
 * the product. `requirePlatformOwner()` answers everyone else with notFound()
 * (404, not 403, so the console's existence is not advertised), and the
 * seeded tenant this suite signs in as is not the owner. Their 404 is the
 * guard working.
 *
 * Detected from the source rather than listed by name: the next owner-only
 * page should not have to be remembered here, and a page that stops guarding
 * itself should rejoin the contract on its own.
 */
function isPlatformOwnerPage(file: string): boolean {
  return readFileSync(file, "utf8").includes("requirePlatformOwner(");
}

function appPageRoutes(): string[] {
  const routes: string[] = [];
  const walk = (dir: string, route: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        // Route groups contribute no URL segment; parameterised segments need
        // an id this test has no honest way to choose.
        if (entry.name.startsWith("[")) continue;
        const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
        walk(join(dir, entry.name), `${route}${segment}`);
      } else if (entry.name === "page.tsx") {
        if (isPlatformOwnerPage(join(dir, entry.name))) continue;
        routes.push(route || "/app");
      }
    }
  };
  walk("app/app", "/app");
  return [...new Set(routes)].sort();
}

const ROUTES = appPageRoutes().filter((route) => !EXCLUDED.has(route));

test.describe("every nav-reachable page opens", () => {
  test("the route list is real", () => {
    // A filesystem walk that silently returned [] would turn this whole file
    // into a green no-op, which is the failure mode a derived list has.
    expect(ROUTES.length).toBeGreaterThan(80);
    expect(ROUTES).toContain("/app/production/projects");
    expect(ROUTES).toContain("/app/estimates");
    expect(ROUTES).not.toContain("/app/system/status-probe");
    // The owner-console detection is load-bearing: without it these two 404
    // for the seeded tenant and the walk reports the guard as a defect.
    expect(ROUTES).not.toContain("/app/observability");
    expect(ROUTES).not.toContain("/app/timeline");
  });

  test("all of them", async ({ page }) => {
    skipUnless("tenantA");
    // One hundred navigations against a cold server. The per-page timeout is
    // what fails a hung page; this is the budget for the walk.
    test.setTimeout(600_000);
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    const broken: string[] = [];
    for (const route of ROUTES) {
      let status: number | null = null;
      try {
        const response = await page.goto(route, {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        });
        status = response?.status() ?? null;
        if (status !== 200) {
          broken.push(`${route} -> HTTP ${status ?? "no response"}`);
          continue;
        }
        // Paired positive. "Logout" only renders inside the authenticated
        // shell, so this separates a real page from a sign-in bounce or an
        // empty flushed shell.
        const settled = new URL(page.url()).pathname;
        if (!settled.startsWith("/app")) {
          broken.push(`${route} -> bounced to ${settled}`);
          continue;
        }
        await expect(page.locator("body")).toContainText(/logout/i, {
          timeout: 15_000,
        });
      } catch (error) {
        broken.push(
          `${route} -> ${status === null ? "" : `HTTP ${status}, `}${
            error instanceof Error ? error.message.split("\n")[0] : String(error)
          }`,
        );
      }
    }

    // Every failure at once. Failing on the first would hide the other
    // ninety-nine behind one fix.
    expect(broken, `${broken.length} of ${ROUTES.length} pages did not open`).toEqual([]);
  });
});
