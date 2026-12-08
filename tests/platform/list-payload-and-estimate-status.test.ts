/**
 * Two defects ported from donor commit 27ebb0ee.
 *
 * A. The estimate list's filter pills stopped at ACCEPTED, so a DECLINED,
 *    EXPIRED, REVISION_REQUESTED, APPROVED or ARCHIVED estimate was reachable
 *    only by scanning "All", where it rendered as a raw enum. The builder's
 *    <select> omitted REVISION_REQUESTED, so a row in that state could not be
 *    put back into it once the dropdown was touched.
 *
 * B. /app/locations read the whole LocationListing table with no projection,
 *    and /app/production/cast let the browser fetch the uncapped roster API
 *    and filter it client-side, so a filter narrowed what had already loaded
 *    rather than the roster.
 *
 * The behavioural half of A is tests/e2e/estimate-status-reachability.spec.ts:
 * it puts a real DECLINED estimate in the database and proves a producer can
 * reach it. This file locks the shapes that let the defects exist.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { EstimateStatus } from "@prisma/client";
import {
  ESTIMATE_STATUSES,
  ESTIMATE_STATUS_BADGE_CLASSES,
  ESTIMATE_STATUS_LABELS,
  ESTIMATE_STATUS_SELECT_CLASSES,
  SELECTABLE_ESTIMATE_STATUSES,
  estimateStatusLabel,
} from "../../lib/estimate-status";
import {
  KNOWN_UNBOUNDED_DEBT,
  UNBOUNDED_READ_ALLOWLIST,
  scanUnboundedListReads,
  topLevelBounds,
} from "../../lib/list-payload-scan";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

const ALL_STATUSES = Object.values(EstimateStatus) as string[];

// ─────────────────────────────────────────────────────────────
// A. Estimate status coverage
// ─────────────────────────────────────────────────────────────

describe("estimate status coverage", () => {
  test("derives the producer-facing status list from the Prisma enum", () => {
    assert.deepEqual([...ESTIMATE_STATUSES].sort(), [...ALL_STATUSES].sort());

    for (const status of ALL_STATUSES) {
      const key = status as EstimateStatus;
      assert.ok(
        ESTIMATE_STATUS_LABELS[key],
        `${status} needs a producer-facing label`,
      );
      assert.ok(
        ESTIMATE_STATUS_BADGE_CLASSES[key],
        `${status} needs a list badge treatment`,
      );
      assert.ok(
        ESTIMATE_STATUS_SELECT_CLASSES[key],
        `${status} needs a builder select treatment`,
      );
    }
  });

  test("never renders a raw enum value at the producer", () => {
    assert.equal(estimateStatusLabel("REVISION_REQUESTED"), "Revision requested");
    // Unknown values fall back to the raw string rather than crashing.
    assert.equal(estimateStatusLabel("SOMETHING_NEW"), "SOMETHING_NEW");
  });

  test("the builder offers every status a producer may set", () => {
    // PE history: readable, labelled, filterable, but not something a producer
    // can put an estimate back into.
    assert.deepEqual(SELECTABLE_ESTIMATE_STATUSES, [
      "DRAFT",
      "SENT",
      "REVISION_REQUESTED",
      "ACCEPTED",
      "DECLINED",
      "EXPIRED",
    ]);
  });

  test("no status surface carries its own second copy of the list", () => {
    for (const rel of [
      "app/app/estimates/EstimateList.tsx",
      "app/app/estimates/EstimateBuilder.tsx",
    ]) {
      const file = read(rel);

      // A single reference like `status === "ACCEPTED"` is business logic and
      // is fine. A literal ARRAY of statuses is the second copy: that is what
      // went short and left DECLINED and EXPIRED off the filter row.
      const statusArrays = [...file.matchAll(/\[[^[\]]*\]/g)]
        .map((match) => match[0])
        .filter((literal) =>
          ALL_STATUSES.some((status) => literal.includes(`"${status}"`)),
        );
      assert.deepEqual(
        statusArrays,
        [],
        `${rel} declares its own list of estimate statuses instead of using the shared one`,
      );
      assert.ok(
        file.includes("@/lib/estimate-status"),
        `${rel} must read the status list from @/lib/estimate-status`,
      );
    }
  });

  test("a filter pill exists for every status that has rows", () => {
    const file = read("app/app/estimates/EstimateList.tsx");
    // The status half of the row must still be spread from the shared list, so
    // a new enum value gets a pill on its own. The row also carries pills that
    // are not statuses at all ("All", "Replied"), which is why this matches the
    // spread rather than the whole literal.
    assert.ok(
      /const FILTER_TABS = \["All",[^\]]*\.\.\.ESTIMATE_STATUSES\]/.test(file),
      "the filter pills must be derived from the enum-backed status list",
    );
    // A pill renders when its status has rows or when it is the active filter,
    // so no row is reachable only by scanning "All" and no dead zero-count
    // pill sits in the filter row.
    assert.ok(
      file.includes("(statusCounts[tab] ?? 0) > 0 || filter === tab"),
      "a pill must render whenever its status has rows",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// B. List payload
// ─────────────────────────────────────────────────────────────

/** Workspace lists whose row count grows with the business. */
const PAGINATED_LIST_PAGES = [
  {
    route: "/app/locations",
    page: "app/app/locations/page.tsx",
    client: "app/app/locations/LocationListingsPageClient.tsx",
  },
  {
    route: "/app/production/cast",
    page: "app/app/production/cast/page.tsx",
    client: "app/app/production/cast/CastRosterClient.tsx",
  },
  {
    route: "/app/people",
    page: "app/app/people/page.tsx",
    client: "app/app/people/PeopleListClient.tsx",
  },
];

describe("list payload", () => {
  test("every growing list has a page size, a clamped page index, and a page count", () => {
    for (const { route, page, client } of PAGINATED_LIST_PAGES) {
      const server = read(page);
      assert.ok(
        server.includes("PAGE_SIZE"),
        `${route}: ${page} must declare a PAGE_SIZE so the list cannot render the whole table`,
      );
      assert.ok(
        server.includes("totalPages"),
        `${route}: ${page} must compute totalPages and pass it to the client`,
      );
      assert.ok(
        /\bclampPage\b/.test(server),
        `${route}: ${page} must clamp the ?page= parameter`,
      );
      assert.ok(
        read(client).includes("totalPages"),
        `${route}: ${client} must render page controls from totalPages`,
      );
    }
  });

  test("the location scrape payload and images JSON stay off the wire", () => {
    const server = read("app/app/locations/page.tsx");
    const client = read("app/app/locations/LocationListingsPageClient.tsx");

    // The header comment quotes the old query on purpose, so only code counts.
    const serverCode = server
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.ok(
      !serverCode.includes("take: 2000"),
      "app/app/locations/page.tsx must not read the library with a bare cap and no projection",
    );

    const start = server.indexOf("const SCOUT_SELECT");
    const end = server.indexOf("} satisfies Prisma.LocationListingSelect");
    assert.ok(start >= 0 && end > start, "the library read must go through SCOUT_SELECT");
    const scoutSelect = server.slice(start, end);
    for (const column of ["raw", "images"]) {
      assert.ok(
        !new RegExp(`\\b${column}:`).test(scoutSelect),
        `app/app/locations/page.tsx must not select the heavy ${column} column for the whole library`,
      );
    }

    // The browser must never receive a whole LocationListing row. Cards arrive
    // already classified; taking the Prisma row type as a prop is how the
    // description, shortDescription and amenities columns leaked.
    assert.ok(
      !client.includes("@prisma/client"),
      "LocationListingsPageClient must not take whole Prisma LocationListing rows as props",
    );
    assert.ok(
      client.includes("cards: LocationScoutCard[]"),
      "LocationListingsPageClient must receive one page of pre-classified cards",
    );
  });

  test("the cast roster is filtered by the server, not in the browser", () => {
    const client = read("app/app/production/cast/CastRosterClient.tsx");
    assert.ok(
      !client.includes("/api/production/cast"),
      "CastRosterClient must not fetch the uncapped roster endpoint; the server page paginates",
    );
    assert.ok(
      client.includes("cast: CastMemberRow[]"),
      "CastRosterClient must receive one server-paginated page of rows as a prop",
    );
    // A client-side filter over one page would silently search that page only.
    assert.ok(
      !/\bresults\s*=\s*results\.filter\(/.test(client),
      "CastRosterClient must not re-filter rows the server already filtered",
    );
  });

  test("a relation's own bounds do not count as the parent's", () => {
    // This is the shape that hid /app/pipeline: the parent read had neither a
    // cap nor a projection, and a flat text search saw the `take: 6` on one
    // relation and the `select:` on another and called it bounded.
    const nestedOnly = `{
      where: { deletedAt: null },
      include: {
        contact: true,
        activities: { orderBy: { createdAt: "desc" }, take: 6 },
        estimates: { take: 4, select: { id: true, title: true } },
      },
      orderBy: { updatedAt: "desc" },
    }`;
    assert.deepEqual(topLevelBounds(nestedOnly), {
      hasSelect: false,
      hasTake: false,
      takeLiteral: null,
    });

    // The bounds that ARE the parent's still read as the parent's.
    assert.deepEqual(
      topLevelBounds(`{ where: { x: 1 }, take: 50, include: { a: true } }`),
      { hasSelect: false, hasTake: true, takeLiteral: 50 },
    );
    assert.deepEqual(
      topLevelBounds(`{ select: { id: true }, include: { a: { take: 3 } } }`),
      { hasSelect: true, hasTake: false, takeLiteral: null },
    );
    // A cap that is really "the whole table, probably".
    assert.equal(
      topLevelBounds(`{ take: 2000, orderBy: { id: "asc" } }`).takeLiteral,
      2_000,
    );
    // A named constant is a cap; the scanner cannot read its value, and a
    // page that named one has already answered the question.
    assert.deepEqual(topLevelBounds(`{ take: CLOSED_WINDOW }`), {
      hasSelect: false,
      hasTake: true,
      takeLiteral: null,
    });
    // Array literals nest too: an orderBy list must not shift the depth count.
    assert.deepEqual(
      topLevelBounds(`{ orderBy: [{ a: "asc" }], include: { b: { take: 2 } } }`),
      { hasSelect: false, hasTake: false, takeLiteral: null },
    );
  });

  test("no workspace list read is unbounded in both rows and columns", () => {
    const findings = scanUnboundedListReads(REPO_ROOT).filter(
      (finding) => !(finding.file in KNOWN_UNBOUNDED_DEBT),
    );
    assert.deepEqual(
      findings,
      [],
      `unbounded findMany on a workspace surface:\n${findings
        .map((f) => `  ${f.file}:${f.line} (${f.reason}) ${f.snippet}`)
        .join("\n")}\nBound the query; or, if the row count is small and stays ` +
        `small, add the file to UNBOUNDED_READ_ALLOWLIST with a reason. ` +
        `KNOWN_UNBOUNDED_DEBT is for tables that grow with the business and ` +
        `is a register, not an exemption.`,
    );
  });

  test("the debt register only shrinks", () => {
    // Every entry has to still produce a finding. Bounding a page therefore
    // forces its line out of the register, rather than leaving behind a claim
    // that stopped being true, which is how the allowlist above went stale
    // enough to hide /app/pipeline for as long as it did.
    const findings = scanUnboundedListReads(REPO_ROOT);
    for (const [file, reason] of Object.entries(KNOWN_UNBOUNDED_DEBT)) {
      assert.ok(
        reason.trim().length > 10,
        `${file} needs to say what grows it`,
      );
      assert.ok(
        findings.some((finding) => finding.file === file),
        `${file} is bounded now; drop it from KNOWN_UNBOUNDED_DEBT`,
      );
      assert.ok(
        !(file in UNBOUNDED_READ_ALLOWLIST),
        `${file} cannot be both deliberate and known debt`,
      );
    }
  });

  test("every allowlisted unbounded read still exists and carries a reason", () => {
    for (const [file, reason] of Object.entries(UNBOUNDED_READ_ALLOWLIST)) {
      assert.ok(
        reason.trim().length > 20,
        `${file} needs a real reason, not a placeholder`,
      );
      // A stale allowlist entry is a guard that has quietly stopped guarding.
      assert.ok(
        read(file).includes(".findMany("),
        `${file} no longer has an unbounded read; drop it from the allowlist`,
      );
    }
  });
});
