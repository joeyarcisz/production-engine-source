/**
 * The public marketplace (lib/marketplace/listings.ts) may only list what the
 * product can really do. Each test pins one half of that promise against its
 * source: the integration catalog, the in-app integrations page that "Connect"
 * opens, the plan rule that gates a connection, and the deployment's own
 * credentials.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PUBLIC_PLANS } from "@/lib/billing/catalog";
import { CUSTOMER_INTEGRATION_PROVIDERS } from "@/lib/integrations/catalog";
import {
  APP_LISTINGS,
  CONNECTION_GROUPS,
  CONNECTION_GROUP_BLURB,
  CONNECTION_LISTINGS,
  availableConnections,
  catalogAnchor,
  getConnectionListing,
  planLine,
} from "@/lib/marketplace/listings";

const ROOT = process.cwd();
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("every catalog connection has a listing that uses the catalog's own words", () => {
  for (const provider of CUSTOMER_INTEGRATION_PROVIDERS) {
    const listing = CONNECTION_LISTINGS.find((entry) => entry.anchor === catalogAnchor(provider.id));
    assert.ok(listing, `${provider.id} is connectable in the app but missing from the marketplace`);
    assert.equal(listing.summary, provider.description, `${provider.id} summary drifted from the catalog`);
  }
});

test("every Connect anchor exists on the in-app integrations page", () => {
  const manager = read("components/system/IntegrationsManager.tsx");
  assert.ok(
    manager.includes("id={`connect-${integration.id}`}"),
    "IntegrationsManager rows lost their connect-<id> anchor",
  );
  const inApp = [
    read("app/app/system/integrations/page.tsx"),
    ...readdirSync(path.join(ROOT, "components/system"))
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => read(`components/system/${file}`)),
  ].join("\n");
  for (const listing of CONNECTION_LISTINGS) {
    const catalogId = CUSTOMER_INTEGRATION_PROVIDERS.find(
      (provider) => catalogAnchor(provider.id) === listing.anchor,
    )?.id;
    if (catalogId) {
      assert.ok(manager.includes(`id: "${catalogId}"`), `${catalogId} is not a row on the in-app list`);
    } else {
      assert.ok(inApp.includes(`id="${listing.anchor}"`), `no element with id="${listing.anchor}" in the app`);
    }
  }
});

test("each plan line names the plan that really gates the connection", () => {
  const expected: Record<string, string> = {
    quickbooks: "The Production Engine plan.",
    "bank-feed": "The Production Engine plan. The feed starts once the plan's first payment goes through.",
    "claude-and-chatgpt": "The Production Engine plan.",
    "developer-api": "The Production Engine plan.",
  };
  for (const listing of CONNECTION_LISTINGS) {
    assert.equal(planLine(listing), expected[listing.slug] ?? "Every plan.", listing.slug);
  }
});

test("a plan line only names plans the public site already shows", () => {
  const published = new Set(PUBLIC_PLANS.map((plan) => plan.name));
  const named = /^The (.+?) plan\./;
  for (const listing of CONNECTION_LISTINGS) {
    const line = planLine(listing);
    assert.ok(!/\bFree\b/.test(line), `${listing.slug} names an unpublished plan: ${line}`);
    const plan = named.exec(line)?.[1];
    if (plan) assert.ok(published.has(plan), `${listing.slug} names ${plan}, which /pricing does not show`);
  }
});

test("listings are unique, grouped, and never list Production Engine's own billing", () => {
  const slugs = CONNECTION_LISTINGS.map((listing) => listing.slug);
  assert.equal(new Set(slugs).size, slugs.length, "duplicate slug");
  const anchors = CONNECTION_LISTINGS.map((listing) => listing.anchor);
  assert.equal(new Set(anchors).size, anchors.length, "duplicate anchor");
  for (const listing of CONNECTION_LISTINGS) {
    assert.ok(CONNECTION_GROUPS.includes(listing.group), `${listing.slug} has no group`);
    assert.ok(listing.details.length > 0, `${listing.slug} says nothing about what moves`);
  }
  assert.ok(!slugs.some((slug) => slug.includes("stripe")), "Stripe is billing, not a customer connection");
  for (const app of APP_LISTINGS) {
    assert.match(app.href, /^https:\/\//, `${app.name} needs a real link`);
  }
});

test("marketplace copy has no em dashes", () => {
  const copy = JSON.stringify([CONNECTION_LISTINGS, APP_LISTINGS, CONNECTION_GROUP_BLURB]);
  assert.ok(!copy.includes(String.fromCharCode(0x2014)));
});

test("a sign-in the deployment has no credentials for is not offered", () => {
  const keys = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"] as const;
  const saved = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) delete process.env[key];
    assert.equal(getConnectionListing("google-contacts"), null);
    assert.ok(!availableConnections().some((listing) => listing.slug.startsWith("google-")));

    process.env.GOOGLE_OAUTH_CLIENT_ID = "client";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
    assert.ok(getConnectionListing("google-contacts"));
    assert.ok(availableConnections().some((listing) => listing.slug === "google-calendar"));
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
});
