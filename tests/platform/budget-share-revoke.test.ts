/**
 * A budget revoke that did not happen says the budget is still reachable.
 *
 * ShareBudgetPanel already confirmed and sent the DELETE, but a refusal said
 * "Could not revoke the link. Try again." That reads like a glitch, and a
 * producer who closes the modal on it believes the link is dead while it goes
 * on serving cost detail to anyone holding the URL. The Book, the closed
 * cover and the cinematography plan all say it plainly, so the budget now uses
 * the same sentence (REVOKE_FAILED) in an alert slot.
 *
 * The panel loads its share state in an effect, so a static render never
 * reaches the Revoke button. These checks read the source instead, the way
 * cinematography-plan-share-revoke.test.ts does.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REVOKE_FAILED } from "../../app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

const ROOT = process.cwd();
const panel = readFileSync(path.join(ROOT, "components/admin/budget/ShareBudgetPanel.tsx"), "utf8");

function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `missing ${JSON.stringify(start)}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to >= 0, `missing ${JSON.stringify(end)} after ${JSON.stringify(start)}`);
  return source.slice(from, to);
}

const revoke = between(panel, "async function revoke()", "\n  }\n");

test("the budget revoke asks before it sends anything", () => {
  const asked = revoke.indexOf("window.confirm(");
  const sent = revoke.indexOf('method: "DELETE"');
  assert.ok(asked >= 0, "revoke must confirm");
  assert.ok(sent > asked, "the DELETE must come after the confirm");
  assert.match(revoke.slice(asked, sent), /\)\s*\{\s*return;\s*\}/, "declining must return first");
  assert.match(revoke, /const res = await fetch\(endpoint, \{ method: "DELETE" \}\);/);
  assert.match(panel, /const endpoint = `\/api\/production\/projects\/\$\{projectId\}\/budget\/share`;/);
  const route = path.join(ROOT, "app/api/production/projects/[id]/budget/share/route.ts");
  assert.ok(existsSync(route), `no route file at ${route}`);
  assert.match(readFileSync(route, "utf8"), /export const DELETE\b/);
});

test("a refused or failed revoke says the link is still live, in the house sentence", () => {
  assert.match(
    panel,
    /import \{ REVOKE_FAILED \} from "@\/app\/app\/production\/projects\/\[id\]\/book\/ClosedJobLinkRevokes";/,
  );
  // Both the non-ok answer and the thrown request have to say it.
  assert.equal((revoke.match(/setError\(REVOKE_FAILED\)/g) ?? []).length, 2);
  assert.doesNotMatch(panel, /Could not revoke/);
  assert.equal(
    REVOKE_FAILED,
    "The link was not revoked and is still live. Anyone holding the URL can still open it.",
  );
});

test("a revoked link takes the server's answer, and the refusal reaches an alert", () => {
  assert.match(revoke, /if \(res\.ok\) setState\(await res\.json\(\)\);/);
  const slot = between(panel, "{error ? (", ") : null}");
  assert.match(slot, /role="alert"/);
  assert.match(slot, /\{error\}/);
});
