/**
 * A closed job's Book cover can revoke its client links and do nothing else.
 *
 * The cover used to render nothing on a closed job. The Book's own link 404s
 * while the job is closed, but its token is never cleared, so reopening the job
 * served the old link again, and nothing on screen could take it back. The
 * budget and cinematography plan links are worse off: their public pages do not
 * check the job, and neither panel renders on a closed job. Every DELETE stays
 * open on a closed job (lib/share-route-handler.ts), so the cover now lists the
 * links the job still holds, each with a Revoke and nothing that mints one.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectClosedProvider } from "../../components/admin/production/project-shell/ProjectClosedContext";
import ProductionBookCoverActions from "../../app/app/production/projects/[id]/book/ProductionBookCoverActions";
import {
  closedJobLinkRows,
  REVOKE_FAILED,
  revokeClientLink,
  type ClosedJobClientLinks,
} from "../../app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

const ROOT = process.cwd();
const projectId = "proj_closed_links";

const ALL_LINKS: ClosedJobClientLinks = {
  book: true,
  budget: true,
  cinematographyPlans: [{ id: "plan_a", title: "Day exterior look" }],
};
const NO_LINKS: ClosedJobClientLinks = { book: false, budget: false, cinematographyPlans: [] };

/** What ShareBookPanel offers when a link can be made or rotated. */
const MINTING_CONTROLS = [
  "Share / Send",
  "Create share link",
  "Expires after",
  "Rotate expiry",
  "Regenerate link",
] as const;

function cover(isClosed: boolean, clientLinks: ClosedJobClientLinks) {
  return renderToStaticMarkup(
    createElement(
      ProjectClosedProvider,
      { isClosed },
      createElement(ProductionBookCoverActions, { projectId, clientLinks }),
    ),
  );
}

/** The route file an /api path resolves to. */
function routeFile(apiPath: string): string {
  const segments = apiPath
    .replace(`/api/production/projects/${projectId}`, "/api/production/projects/[id]")
    .replace("/plans/plan_a/", "/plans/[planId]/");
  return path.join(ROOT, "app", segments, "route.ts");
}

describe("the closed cover", () => {
  test("lists every link the job holds with a Revoke, and nothing that mints one", () => {
    const html = cover(true, ALL_LINKS);
    assert.match(html, /Client links/);
    assert.match(html, /Production Book/);
    assert.match(html, />Budget</);
    assert.match(html, /Cinematography Plan: Day exterior look/);
    assert.equal((html.match(/>Revoke</g) ?? []).length, 3, "one Revoke per link");
    for (const control of MINTING_CONTROLS) {
      assert.doesNotMatch(html, new RegExp(control), `a closed cover must not offer "${control}"`);
    }
  });

  test("shows nothing when the job holds no link", () => {
    assert.equal(cover(true, NO_LINKS), "");
  });

  test("an open cover keeps Share / Send and shows no revoke list", () => {
    const html = cover(false, ALL_LINKS);
    assert.match(html, /Share \/ Send/);
    assert.doesNotMatch(html, /Client links/);
  });
});

describe("each row revokes through its own share route", () => {
  const rows = closedJobLinkRows(projectId, ALL_LINKS);

  test("the Book, the budget and a plan, in that order", () => {
    assert.deepEqual(
      rows.map((row) => row.path),
      [
        `/api/production/projects/${projectId}/book/share`,
        `/api/production/projects/${projectId}/budget/share`,
        `/api/production/projects/${projectId}/cinematography/plans/plan_a/share`,
      ],
    );
  });

  test("every path is a route that exports DELETE", () => {
    for (const row of rows) {
      const file = routeFile(row.path);
      assert.ok(existsSync(file), `${row.path} has no route file at ${file}`);
      assert.match(
        readFileSync(file, "utf8"),
        /export const DELETE\b/,
        `${file} must export DELETE`,
      );
    }
  });
});

describe("a revoke that did not happen says the link is still live", () => {
  test("the DELETE goes to the row's path", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchStub = (async (input: string, init?: RequestInit) => {
      calls.push([input, init]);
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    assert.equal(await revokeClientLink("/api/x/share", fetchStub), null);
    assert.deepEqual(calls, [["/api/x/share", { method: "DELETE" }]]);
  });

  test("a refused DELETE reports it", async () => {
    const refused = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    assert.equal(await revokeClientLink("/api/x/share", refused), REVOKE_FAILED);
  });

  test("a request that never landed reports it", async () => {
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    assert.equal(await revokeClientLink("/api/x/share", offline), REVOKE_FAILED);
  });

  test("the words are ShareBookPanel's, because it is the same action", () => {
    const panel = readFileSync(
      path.join(ROOT, "components/production-book/ShareBookPanel.tsx"),
      "utf8",
    );
    const revoke = panel.slice(panel.indexOf("const revoke = async"));
    const sentence = /setFailure\(\s*\n?\s*"([^"]+)"/.exec(revoke)?.[1];
    assert.ok(sentence, "ShareBookPanel must report a revoke failure");
    assert.equal(REVOKE_FAILED, sentence);
  });
});
