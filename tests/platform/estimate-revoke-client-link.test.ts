/**
 * Live 2026-09-23: Revoke Link warned of "a 404", never said the estimate stays
 * Sent or that sharing again makes a new link, and a producer (not owner or
 * admin) got a generic failure from every client-link button. The revoked
 * client landed on a page telling them to contact Production Engine.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const builder = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const route = readFileSync("app/api/estimates/[id]/view-token/route.ts", "utf8");
const notFound = readFileSync("app/estimate/[token]/not-found.tsx", "utf8");

test("client links stay an owner or admin action", () => {
  assert.equal((route.match(/authorizeRequest\(\{ adminOnly: true \}\)/g) ?? []).length, 2);
});

test("a refused producer is told why, on both mint and revoke", () => {
  assert.match(builder, /const CLIENT_LINK_ADMIN_ONLY =\s*"Only an owner or admin/);
  const mint = builder.slice(builder.indexOf("async function ensureViewToken("));
  assert.match(mint.slice(0, 900), /res\.status === 403\s*\?\s*CLIENT_LINK_ADMIN_ONLY/);
  const revoke = builder.slice(builder.indexOf("Turn off the client link?"));
  assert.match(revoke.slice(0, 1200), /res\.status === 403\) \{\s*toast\.error\(CLIENT_LINK_ADMIN_ONLY\)/);
});

test("the confirm says what happens and the button names the link", () => {
  assert.match(builder, /the estimate stays Sent\. Sharing again creates a new link\./);
  assert.doesNotMatch(builder, /get a 404/);
  assert.match(builder, />\s*Revoke Client Link\s*</);
});

test("the revoked client is sent back to the sender, not to Production Engine", () => {
  assert.doesNotMatch(notFound, /SITE_URL|contact us|Visit Site/);
  assert.match(notFound, /Ask the person who sent it for a current\s+link/);
});

test("a revoke that did not happen says the link is still live", () => {
  // "Could not revoke link. Try again." read like a glitch; the portal link
  // kept opening the estimate. Every other share revoke says it plainly.
  const revoke = builder.slice(builder.indexOf("Turn off the client link?"));
  const handler = revoke.slice(0, revoke.indexOf("Revoke Client Link"));
  assert.match(handler, /if \(!res\.ok\) \{\s*throw new Error/);
  assert.match(handler, /catch \(error\) \{[\s\S]*?toast\.error\(REVOKE_FAILED\);/);
  assert.doesNotMatch(builder, /Could not revoke link/);
  assert.match(
    builder,
    /import \{ REVOKE_FAILED \} from "@\/app\/app\/production\/projects\/\[id\]\/book\/ClosedJobLinkRevokes";/,
  );
});
