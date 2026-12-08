/**
 * An open job's cinematography plan can take back the link it handed out.
 *
 * The plan row could mint a public link (Share Link) and copy it, and nothing
 * on the row could revoke it. The route always could: DELETE on the plan's
 * share route clears the token and stamps shareRevokedAt. So a producer who
 * sent a plan to the wrong DP, or sent it too early, had no way to cut it off
 * short of closing the job and using the Book cover's revoke list.
 *
 * The row now has a Revoke beside Copy Share Link and Open. It confirms first,
 * sends the same DELETE the closed job's Book cover sends (revokeClientLink),
 * and a refusal says the link is still live, in ShareBookPanel's words.
 *
 * The panel fetches its plans and share state in effects, so a static render
 * never reaches the share row. These checks read the source instead, the way
 * the other share panel guards do (share-panels-report-refusal.test.ts).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  REVOKE_FAILED,
  revokeClientLink,
} from "../../app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

const ROOT = process.cwd();
const panel = readFileSync(
  path.join(ROOT, "components/cinematography/CinematographyAIPanel.tsx"),
  "utf8",
);

/** The source between two markers, which must both be present. */
function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `missing ${JSON.stringify(start)}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to >= 0, `missing ${JSON.stringify(end)} after ${JSON.stringify(start)}`);
  return source.slice(from, to);
}

const handler = between(panel, "async function revokeShare()", "\n  }\n");
const shareRow = between(panel, "{visibleShareUrl ? (", ") : shareError ? (");

describe("the plan's share row", () => {
  test("offers Revoke beside Copy Share Link and Open, only where a link is shown", () => {
    assert.match(shareRow, /Copy Share Link/);
    assert.match(shareRow, />\s*Open\s*</);
    assert.match(shareRow, /onClick=\{revokeShare\}/);
    assert.match(shareRow, /"Revoking\.\.\." : "Revoke"/);
    assert.equal(
      (panel.match(/onClick=\{revokeShare\}/g) ?? []).length,
      1,
      "Revoke belongs to the row that shows the link, nowhere else",
    );
  });
});

describe("revoking a plan's link", () => {
  test("asks before it sends anything", () => {
    const asked = handler.indexOf("confirm(");
    const sent = handler.indexOf("revokeClientLink(");
    assert.ok(asked >= 0, "revokeShare must confirm");
    assert.ok(sent > asked, "the DELETE must come after the confirm");
    assert.match(
      handler.slice(asked, sent),
      /\)\)\s*\{\s*return;\s*\}/,
      "declining the confirm must return before the DELETE",
    );
    assert.match(handler, /The URL will stop working immediately/);
  });

  test("sends the closed cover's DELETE to this plan's own share route", () => {
    assert.match(
      panel,
      /import \{ revokeClientLink \} from "@\/app\/app\/production\/projects\/\[id\]\/book\/ClosedJobLinkRevokes";/,
    );
    assert.match(panel, /const base = `\/api\/production\/projects\/\$\{projectId\}\/cinematography`;/);
    assert.match(handler, /revokeClientLink\(`\$\{base\}\/plans\/\$\{plan\.id\}\/share`\)/);
    const route = path.join(
      ROOT,
      "app/api/production/projects/[id]/cinematography/plans/[planId]/share/route.ts",
    );
    assert.ok(existsSync(route), `no route file at ${route}`);
    assert.match(readFileSync(route, "utf8"), /export const DELETE\b/);
  });

  test("a revoked link leaves the row, and a refused one stays with the warning under it", () => {
    assert.match(handler, /if \(failure\) setRevokeFailure\(failure\);\s*else setShare\(null\);/);
    const slot = between(panel, "{revokeFailure ? (", ") : null}");
    assert.match(slot, /role="alert"/);
    assert.match(slot, /\{revokeFailure\}/);
  });

  test("minting a new link clears a warning about the old one", () => {
    const create = between(panel, "async function createShare()", "\n  }\n");
    assert.match(create, /setShare\(data\);\s*(?:\/\/[^\n]*\n\s*)*setRevokeFailure\(null\);/);
  });
});

describe("a plan revoke that did not happen says the link is still live", () => {
  const planPath = "/api/production/projects/proj_open/cinematography/plans/plan_a/share";

  test("in the house sentence", () => {
    assert.equal(
      REVOKE_FAILED,
      "The link was not revoked and is still live. Anyone holding the URL can still open it.",
    );
  });

  test("when the route refuses", async () => {
    const refused = (async () =>
      new Response(JSON.stringify({ error: "Plan not found" }), { status: 404 })) as typeof fetch;
    assert.equal(await revokeClientLink(planPath, refused), REVOKE_FAILED);
  });

  test("when the request never lands", async () => {
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    assert.equal(await revokeClientLink(planPath, offline), REVOKE_FAILED);
  });

  test("and reports nothing when the route clears the link", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const cleared = (async (input: string, init?: RequestInit) => {
      calls.push([input, init]);
      return new Response(JSON.stringify({ enabled: false, url: null }), { status: 200 });
    }) as typeof fetch;
    assert.equal(await revokeClientLink(planPath, cleared), null);
    assert.deepEqual(calls, [[planPath, { method: "DELETE" }]]);
  });
});
