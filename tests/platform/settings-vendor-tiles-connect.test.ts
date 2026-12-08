/**
 * Every Connect button on Settings has to reach a provider that exists.
 *
 * components/admin/McpIntegrationsCard.tsx renders one tile per entry in its
 * own OAUTH_VENDORS list, each linking to
 * /api/admin/integrations/mcp/<id>/oauth/start. That route resolves the id
 * against lib/integrations/catalog.ts and, when it finds nothing, redirects to
 * /app/system/integrations?integration=<id>&result=not-found. So a typo in the
 * list does not fail loudly: the producer presses Connect, gets carried to a
 * different page, and is told something is missing.
 *
 * Two entries were wrong for as long as the list existed:
 *
 *   "google"  the Google Drive tile. The registry id is google_drive, which is
 *             also what lib/integrations/assistant-tools.ts gates the Drive
 *             tools on, so the one button meant to enable them could not.
 *   "x"       no registry entry at all. X in this product is a single
 *             owner-level blog credential, not a per-workspace connection
 *             (lib/social-copy.ts spells out why), so the tile was removed
 *             rather than repointed.
 *
 * The file carried a comment telling the next person to keep the two lists in
 * sync. It had already been edited once, to correct the registry path it named,
 * without anyone checking the list against that registry. This is that check.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { getOAuthIntegrationProvider } from "../../lib/integrations/catalog";

const CARD = "components/admin/McpIntegrationsCard.tsx";

/** The `id:` of every entry in the card's OAUTH_VENDORS literal. */
function vendorIds(source: string): string[] {
  const start = source.indexOf("const OAUTH_VENDORS = [");
  assert.notEqual(start, -1, `${CARD} must keep an OAUTH_VENDORS list`);
  const end = source.indexOf("] as const;", start);
  assert.notEqual(end, -1, "OAUTH_VENDORS must close with `] as const;`");
  return [...source.slice(start, end).matchAll(/\bid:\s*"([^"]+)"/g)].map(
    (hit) => hit[1],
  );
}

test("every vendor tile resolves to a provider the start route can find", () => {
  const ids = vendorIds(readFileSync(CARD, "utf8"));
  assert.ok(ids.length > 0, "the card must offer at least one vendor");

  const unresolvable = ids.filter((id) => getOAuthIntegrationProvider(id) === null);
  assert.deepEqual(
    unresolvable,
    [],
    `these tiles link to /api/admin/integrations/mcp/<id>/oauth/start for an id lib/integrations/catalog.ts does not have, so Connect lands on ?result=not-found: ${unresolvable.join(", ")}`,
  );
});

test("the Drive tile uses the id the assistant tools are gated on", () => {
  // Two files have to agree for a connected Drive to become usable, and they
  // agree through this string. assistant-tools.ts asks
  // hasConnectedIntegration("google_drive"); the tile has to produce a row
  // under that same id or the tools stay dark on a connected workspace.
  const ids = vendorIds(readFileSync(CARD, "utf8"));
  assert.ok(
    ids.includes("google_drive"),
    "the Google Drive tile must be keyed google_drive",
  );
  assert.ok(
    !ids.includes("google"),
    "`google` is not a provider id in this tree",
  );
});

test("X is not offered as a workspace connection", () => {
  const ids = vendorIds(readFileSync(CARD, "utf8"));
  assert.ok(!ids.includes("x"), "X has no OAuth provider here");

  // The reason, kept next to the rule: one token, owner's own account.
  const socialCopy = readFileSync("lib/social-copy.ts", "utf8");
  assert.match(
    socialCopy,
    /X_ACCESS_TOKEN/,
    "if X ever becomes per-tenant, this guard and lib/social-copy.ts both need rereading",
  );
});

test("the card offers no control whose only outcome is a refusal", () => {
  const source = readFileSync(CARD, "utf8");
  // Test is real for an OAuth connection and 501 for a custom MCP server, so
  // the button is rendered only for the former.
  assert.match(
    source,
    /c\.oauthProvider \?[\s\S]{0,400}?onClick=\{\(\) => handleTest\(c\.id\)\}/,
    "the Test button must be behind the oauthProvider branch",
  );
});

test("the card reads no query parameter that nothing writes", () => {
  const source = readFileSync(CARD, "utf8");
  // The OAuth pair redirects to /app/system/integrations with ?connected= or
  // ?integration=&result=. It has never written ?mcp_oauth=, so a flash map
  // reading that key renders on no code path at all.
  assert.doesNotMatch(
    source,
    /searchParams\.get\("mcp_oauth"\)/,
    "nothing writes ?mcp_oauth=; components/system/IntegrationsManager.tsx reads the real params",
  );
});

test("the OAuth callback still writes the params the other surface reads", () => {
  // The pin above only holds while this stays true. If the callback is ever
  // repointed at Settings, that is a deliberate change and this test is where
  // the reasoning is.
  const callback = readFileSync(
    "app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts",
    "utf8",
  );
  assert.match(callback, /\/app\/system\/integrations/);
  assert.match(callback, /searchParams\.set\("connected", provider\.id\)/);

  const manager = readFileSync("components/system/IntegrationsManager.tsx", "utf8");
  assert.match(manager, /params\.get\("connected"\)/);
  assert.match(manager, /params\.get\("result"\)/);
});

test("testing a custom MCP server refuses by naming what is missing", () => {
  const source = readFileSync(
    "app/api/admin/integrations/mcp/[id]/test/route.ts",
    "utf8",
  );
  // Comments stripped: the route's doc comment quotes the message it replaced,
  // and prose about a fix is not the fix.
  const route = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  // The old refusal blamed "approved provider credentials and an external
  // target", which is the phrasing the genuinely gated stubs use and which
  // sent a connected workspace hunting for a switch that does not exist.
  assert.doesNotMatch(route, /approved provider credentials/);
  assert.match(route, /is not built yet/);
  // and an OAuth connection is tested for real against the provider.
  assert.match(route, /fetchIntegrationAccountLabel/);
  assert.match(route, /updateIntegrationActivity/);
});
