/**
 * The single-estimate client portal at /estimate/[token].
 *
 * Two guarantees, both regressions we have already paid for once:
 *
 * 1. Every client-facing URL that lib/scenario-options.ts hands out resolves to
 *    a route that exists on disk. `singleEstimateUrl()` pointed at
 *    /estimate/<token> for months while only /estimate/options/<token> was
 *    built, so every estimate emailed to a client was a 404.
 *
 * 2. The dollars a client reads are the estimate's real dollars. The database
 *    stores integer cents, so a page that forgets to divide at the read
 *    boundary quotes 100x the real price, which is worse than the 404.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { renderToStaticMarkup } from "react-dom/server";

import { SITE_URL } from "../../lib/data";
import {
  optionsUrl,
  singleEstimateUrl,
} from "../../lib/scenario-options";
import { formatLineItemRateExpression } from "../../lib/estimate-portal";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

const root = process.cwd();

/** Does `/estimate/options/abc` have an app-router page backing it? */
function routeExists(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  let dir = path.join(root, "app");
  for (const segment of segments) {
    const literal = path.join(dir, segment);
    if (existsSync(literal)) {
      dir = literal;
      continue;
    }
    // Fall back to the single dynamic segment a real token would match.
    const dynamic = ["[token]", "[id]", "[slug]"]
      .map((candidate) => path.join(dir, candidate))
      .find((candidate) => existsSync(candidate));
    if (!dynamic) return false;
    dir = dynamic;
  }
  return existsSync(path.join(dir, "page.tsx"));
}

test("every client URL builder resolves to a route that exists", () => {
  const built = [optionsUrl("t".repeat(64)), singleEstimateUrl("t".repeat(64))];
  for (const url of built) {
    assert.ok(url.startsWith(SITE_URL), `${url} is not on the public origin`);
    const pathname = url.slice(SITE_URL.length);
    assert.ok(routeExists(pathname), `no page.tsx backs ${pathname}`);
  }
});

test("no URL builder in scenario-options escapes the check above", () => {
  const source = readFileSync(
    path.join(root, "lib/scenario-options.ts"),
    "utf8",
  );
  // Any `${PUBLIC_BASE_URL}/...` template is a client-facing link. If a new one
  // appears, it has to be added to the list this file asserts on.
  const templates = [...source.matchAll(/\$\{PUBLIC_BASE_URL\}(\/[^`$]*)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    templates.sort(),
    ["/estimate/", "/estimate/options/"].sort(),
    "a new client URL builder was added; extend this test to cover it",
  );
});

test("the rate expression a client reads multiplies out to the line total", () => {
  // Mixed-unit inputs, post-read-boundary (cents / 100): dollars for DAY,
  // cents-per-mile for PER_MILE, a bare percent for PERCENT_OF_*.
  assert.equal(
    formatLineItemRateExpression({
      rateType: "DAY",
      unitRate: 1200,
      quantity: 2,
      days: 3,
      lineTotal: 7200,
    }),
    "$1,200/day × 2 × 3 days",
  );
  assert.equal(
    formatLineItemRateExpression({
      rateType: "PER_MILE",
      unitRate: 72,
      quantity: 150,
      days: 1,
      lineTotal: 108,
    }),
    "$0.72/mi × 150 mi",
  );
  assert.equal(
    formatLineItemRateExpression({
      rateType: "PERCENT_OF_TOTAL",
      unitRate: 20,
      quantity: 1,
      days: 1,
      lineTotal: 1125,
    }),
    "20% of $5,625",
  );
  // A row whose stored numbers cannot produce an expression that closes prints
  // nothing rather than arithmetic a client could read as a claim.
  assert.equal(
    formatLineItemRateExpression({
      rateType: "DAY",
      unitRate: 1200,
      quantity: 1,
      days: 0,
      lineTotal: 1200,
    }),
    "",
  );
});

test("/estimate/[token] renders the estimate's true dollars (DB)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { default: PublicEstimatePage } = await import(
      "../../app/estimate/[token]/page"
    );

    const tenant = await prisma.tenant.create({
      data: { slug: "estimate-portal-link", name: "Portal Tenant" },
    });
    const token = "a".repeat(64);

    await withTenant({ tenantId: tenant.id }, async () => {
      await prisma.tenantConfig.create({
        data: {
          tenantId: tenant.id,
          companyName: "Northgate Pictures",
          homeMarket: "Dallas",
          documentNumberPrefix: "NGP",
          ianaTimezone: "UTC",
        },
      });
      const client = await prisma.client.create({
        data: { tenantId: tenant.id, name: "Acme Co" },
      });
      const estimate = await prisma.estimate.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          title: "Brand Film",
          estimateNumber: "EST-1001",
          status: "SENT",
          shootDays: 2,
          viewToken: token,
          viewTokenExpiresAt: new Date(Date.now() + 86_400_000),
          viewMode: "DETAILED",
          // $7,200 crew + $108 mileage = $7,308.
          totalCents: 730_800,
        },
      });
      await prisma.estimateLineItem.createMany({
        data: [
          {
            tenantId: tenant.id,
            estimateId: estimate.id,
            name: "Director of Photography",
            category: "CREW",
            rateType: "DAY",
            unitRateCents: 120_000,
            quantity: 3,
            days: 2,
            lineTotalCents: 720_000,
            sortOrder: 0,
          },
          {
            tenantId: tenant.id,
            estimateId: estimate.id,
            name: "Mileage",
            category: "TRAVEL",
            rateType: "PER_MILE",
            // cents-per-mile x 100: $0.72/mi.
            unitRateCents: 7_200,
            quantity: 150,
            days: 1,
            lineTotalCents: 10_800,
            sortOrder: 1,
          },
        ],
      });
    });

    const element = await PublicEstimatePage({
      params: Promise.resolve({ token }),
    });
    const html = renderToStaticMarkup(element);

    // The grand total the client reads is the stored cents divided by 100 once.
    assert.match(html, /\$7,308/, "grand total is not the estimate's dollars");
    assert.doesNotMatch(
      html,
      /730,800|\$720,000|\$10,800/,
      "a raw *Cents value reached the client-facing page",
    );
    // Line totals and their arithmetic.
    assert.match(html, /\$7,200/);
    assert.match(html, /\$108/);
    assert.match(html, /\$1,200\/day/);
    assert.match(html, /\$0\.72\/mi/);
    // Tenant identity comes from TenantConfig, never a hardcoded company.
    assert.match(html, /Northgate Pictures/);
    assert.match(html, /EST-1001/);
  } finally {
    await db.stop();
  }
});
