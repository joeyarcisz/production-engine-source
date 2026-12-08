import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * First-run reachability for the vendor money chain.
 *
 * The defect these tests exist to prevent: on a fresh tenant, every page in
 * the vendor -> quote -> commitment -> purchase order -> vendor invoice chain
 * was empty, and each empty state's only call to action pointed at another
 * empty page.
 *
 *   commitments -> "Start sourcing"     -> quotes
 *   quotes      -> "Find a vendor"      -> vendors
 *   vendors     -> (nothing at all)
 *   POs         -> "Review commitments" -> commitments
 *   invoices    -> "Review PO coverage" -> POs
 *
 * The single route to /app/vendors/new sat inside the `profiles.length > 0`
 * branch, so the one page that could have broken the loop only offered the
 * escape once you no longer needed it. POST /api/vendor-quotes,
 * /api/vendor-commitments and /api/vendor-invoices had no UI caller anywhere.
 *
 * These are source-scan tests, matching the house style of
 * vendors-ui-parity.test.ts and purchase-orders-wiring.test.ts. They assert
 * the shape structurally so the circle cannot be reintroduced by editing copy.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/** Every page in the chain, keyed by the route a producer types. */
const CHAIN: Record<string, { file: string; emptyState: string }> = {
  "/app/vendors": {
    file: "app/app/vendors/page.tsx",
    emptyState: "EmptyVendorState",
  },
  "/app/vendors/quotes": {
    file: "app/app/vendors/quotes/page.tsx",
    emptyState: "EmptySourcingState",
  },
  "/app/vendors/commitments": {
    file: "app/app/vendors/commitments/page.tsx",
    emptyState: "EmptyCommitmentState",
  },
  "/app/vendors/purchase-orders": {
    file: "app/app/vendors/purchase-orders/page.tsx",
    emptyState: "EmptyPOState",
  },
  "/app/vendors/invoices": {
    file: "app/app/vendors/invoices/page.tsx",
    emptyState: "EmptyInvoiceState",
  },
};

/**
 * Client components that POST a new record. Mounting one is a direct create
 * affordance: the producer fills it in without leaving the page.
 */
const CREATE_FORMS: Record<string, { file: string; endpoint: string }> = {
  LogVendorQuoteForm: {
    file: "components/vendors/LogVendorQuoteForm.tsx",
    endpoint: "/api/vendor-quotes",
  },
  BookVendorForm: {
    file: "components/vendors/BookVendorForm.tsx",
    endpoint: "/api/vendor-commitments",
  },
  IssuePurchaseOrderForm: {
    file: "components/vendors/IssuePurchaseOrderForm.tsx",
    endpoint: "/api/purchase-orders",
  },
  LogVendorInvoiceForm: {
    file: "components/vendors/LogVendorInvoiceForm.tsx",
    endpoint: "/api/vendor-invoices",
  },
};

/**
 * Routes whose page IS a create form. Linking to one is also a direct create
 * affordance, because the producer lands on fields, not on another list.
 */
const CREATE_ROUTES: Record<string, string[]> = {
  "/app/vendors/new": ["app/app/vendors/new/page.tsx"],
  "/app/production/projects/new": [
    "app/app/production/projects/new/page.tsx",
    "app/app/production/projects/new/NewProjectForm.tsx",
  ],
};

/**
 * Pulls a top-level `function Name(...) { ... }` body out of a page. The
 * closing brace of a top-level declaration is the first `}` in column zero
 * after the declaration, which is exactly what Prettier guarantees here.
 */
function topLevelFunction(source: string, name: string): string {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.notEqual(start, -1, `expected a top-level function ${name}`);
  // `\n}\n`, not `\n}`: a destructured parameter list closes with `\n}: {` in
  // column zero too, and stopping there would truncate the body to its
  // signature. That truncation is silent, so it gets its own guard below.
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `expected ${name} to close at column zero`);
  const body = source.slice(start, end + 3);
  assert.match(body, /return \(/, `${name}'s body did not extract; the scan is wrong`);
  return body;
}

/** Every `href="/app/..."` literal in a fragment of JSX. */
function hrefs(fragment: string): string[] {
  return [...fragment.matchAll(/href=(?:"|\{")(\/app\/[^"'`}]*)/g)].map((m) => m[1]);
}

/** Create forms mounted inline, so the producer never leaves the page. */
function mountedCreateForms(fragment: string): string[] {
  return Object.keys(CREATE_FORMS).filter((component) => fragment.includes(`<${component}`));
}

/** Any way to create something: an inline form, or a link to a form page. */
function directCreateAffordances(fragment: string): string[] {
  return [
    ...mountedCreateForms(fragment),
    ...Object.keys(CREATE_ROUTES).filter((route) => fragment.includes(route)),
  ];
}

/** Links from an empty state to another page in this same chain. */
function chainLinks(fragment: string, self: string): string[] {
  return [...new Set(hrefs(fragment))].filter((href) => href in CHAIN && href !== self);
}

/** Upstream-to-downstream order. A handoff may only go left. */
const CHAIN_ORDER = [
  "/app/vendors",
  "/app/vendors/quotes",
  "/app/vendors/commitments",
  "/app/vendors/purchase-orders",
  "/app/vendors/invoices",
];

/**
 * Source with comments removed. Every positional assertion below runs on
 * this, because a comment that documents a defect naturally quotes the very
 * path or string the assertion is hunting for, and would satisfy it.
 */
function rendered(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function emptyStateBodies(): Map<string, string> {
  const bodies = new Map<string, string>();
  for (const [route, { file, emptyState }] of Object.entries(CHAIN)) {
    bodies.set(route, rendered(topLevelFunction(read(file), emptyState)));
  }
  return bodies;
}

test("every create affordance this chain advertises is real", () => {
  for (const [component, { file, endpoint }] of Object.entries(CREATE_FORMS)) {
    const source = read(file);
    assert.match(source, /^"use client";/, `${file} must be a client component`);
    assert.ok(
      source.includes(`fetch("${endpoint}"`),
      `${component} must POST to ${endpoint}`,
    );
    assert.match(source, /method: "POST"/, `${component} must POST`);
  }
  for (const [route, files] of Object.entries(CREATE_ROUTES)) {
    const source = files.map(read).join("\n");
    assert.match(
      source,
      /<form|<input|<select/,
      `${route} must render a form the producer can fill in`,
    );
  }
});

test("a zero-vendor workspace can create a vendor without leaving /app/vendors", () => {
  const source = read(CHAIN["/app/vendors"].file);
  const body = rendered(source);

  // The original defect, asserted precisely: the route to the create form
  // must be mounted ABOVE the populated/empty fork, not inside the populated
  // branch. If it only exists after that fork, a fresh tenant never sees it.
  const fork = body.indexOf("profiles.length === 0");
  assert.notEqual(fork, -1, "expected the empty/populated fork on the vendors page");
  // The add control is the Add vendors sheet, whose own source carries the
  // link to the create form. The page must mount it above the fork.
  const firstAddControl = body.indexOf("<AddVendorsButton");
  assert.notEqual(firstAddControl, -1, "expected the Add vendors control");
  assert.ok(
    firstAddControl < fork,
    "the Add vendors control must render regardless of how many vendors exist",
  );
  assert.ok(
    read("components/admin/AddVendorsButton.tsx").includes('href="/app/vendors/new"'),
    "the Add vendors sheet must reach the create form",
  );

  // And the empty state itself has to offer it, not just the page chrome.
  const empty = rendered(topLevelFunction(source, CHAIN["/app/vendors"].emptyState));
  assert.ok(
    empty.includes('href="/app/vendors/new"'),
    "the zero-vendor empty state must offer a way to add a vendor",
  );
});

test("empty because you are new reads differently from empty because you filtered", () => {
  const source = read(CHAIN["/app/vendors"].file);
  const empty = topLevelFunction(source, CHAIN["/app/vendors"].emptyState);

  // The filtered branch has to know it is the filtered branch.
  assert.match(empty, /filtered/, "the empty state must be told whether a filter is applied");
  assert.match(
    empty,
    /totalUnfiltered/,
    "the empty state must know the unfiltered count to tell the two cases apart",
  );

  // Two distinct headlines, and a way out of the filter in the filtered one.
  assert.match(empty, /No vendors yet\./);
  assert.match(empty, /No vendor matches this search\./);
  assert.match(empty, /Clear filters/);

  // The old copy addressed someone mid-comparison. It must not come back as
  // rendered text.
  assert.doesNotMatch(rendered(source), /sourcing shape/i);
});

test("every empty state in the chain offers a create path in its own source", () => {
  for (const [route, { emptyState }] of Object.entries(CHAIN)) {
    const empty = emptyStateBodies().get(route)!;
    const affordances = directCreateAffordances(empty);
    assert.ok(
      affordances.length > 0,
      `${route}: its empty state offers no way to create anything (${emptyState})`,
    );
  }
});

test("no empty state points at a page whose own empty state cannot create anything", () => {
  // This is the anti-circle rule, in two halves.
  //
  // Half one: a page that hands the producer off to another chain page must
  // ALSO mount a create form of its own. Otherwise the handoff is the whole
  // offer, which is exactly what the purchase-orders and invoices pages used
  // to be. A link to /app/vendors/new does not satisfy this half: that is the
  // missing-prerequisite branch, not a create path for the record on
  // this page.
  //
  // Half two: the page it hands off to must itself be able to create
  // something. A pointer at another empty page is the bug.
  const bodies = emptyStateBodies();

  for (const [route, body] of bodies) {
    assert.doesNotMatch(
      body,
      new RegExp(`href=(?:"|\\{")${route}(?:"|\`)`),
      `${route}: its empty state links to itself`,
    );

    const links = chainLinks(body, route);
    if (links.length === 0) continue;

    assert.ok(
      mountedCreateForms(body).length > 0,
      `${route}: its empty state hands off to ${links.join(", ")} without offering ` +
        `any create form of its own, which is how the circle started`,
    );

    for (const href of links) {
      assert.ok(
        directCreateAffordances(bodies.get(href)!).length > 0,
        `${route} -> ${href}: the target's empty state has no create path, which is the circle`,
      );
    }
  }
});

test("empty-state handoffs only ever point upstream", () => {
  // A strictly decreasing hop makes a cycle impossible by construction, and
  // rules out nonsense like the invoices page sending a producer to quotes.
  const bodies = emptyStateBodies();
  for (const [route, body] of bodies) {
    const from = CHAIN_ORDER.indexOf(route);
    for (const href of chainLinks(body, route)) {
      const to = CHAIN_ORDER.indexOf(href);
      assert.ok(
        to < from,
        `${route} -> ${href}: an empty state may only hand off to the record ` +
          `that creates this one, never sideways or forward`,
      );
    }
  }
});

test("every write endpoint in the chain has a UI caller", () => {
  // The three POST routes with zero callers were the reason the chain could
  // not be walked at all. Scan the shipped UI, not the tests.
  const endpoints = [
    "/api/vendors",
    "/api/vendor-quotes",
    "/api/vendor-commitments",
    "/api/purchase-orders",
    "/api/vendor-invoices",
  ];

  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(ROOT, dir))) {
      const rel = path.posix.join(dir, entry);
      if (rel.startsWith("app/api")) continue;
      const full = path.join(ROOT, rel);
      if (statSync(full).isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry)) sources.push(readFileSync(full, "utf8"));
    }
  };
  walk("app");
  walk("components");

  for (const endpoint of endpoints) {
    const callers = sources.filter(
      (source) =>
        source.includes(`fetch("${endpoint}"`) || source.includes(`fetch(\`${endpoint}`),
    );
    assert.ok(
      callers.length > 0,
      `POST ${endpoint} has no UI caller, so no producer can ever reach it`,
    );
  }
});

test("chain create forms keep money in integer cents", () => {
  for (const [component, { file }] of Object.entries(CREATE_FORMS)) {
    const source = read(file);
    assert.match(
      source,
      /MONEY_INPUT_PROPS/,
      `${component} must use the shared money input contract`,
    );
    assert.match(
      source,
      /dollarsToCents/,
      `${component} must quantize dollars to cents once, before the request`,
    );
    assert.doesNotMatch(
      source,
      /parseFloat\([^)]*\)\s*\*\s*100/,
      `${component} must not hand-roll a dollars-to-cents multiply`,
    );
  }
});

test("chain pages keep their tenant seam and add no route-level loading shim", () => {
  for (const { file } of Object.values(CHAIN)) {
    const source = read(file);
    assert.match(source, /runPageInTenantScope/, `${file} lost its tenant scope`);
    assert.match(source, /redirect\("\/sign-in"\)/, `${file} lost its signed-out guard`);
  }
  const entries = readdirSync(path.join(ROOT, "app/app/vendors"), {
    recursive: true,
  }) as string[];
  assert.deepEqual(
    entries.filter((entry) => entry.toString().endsWith("loading.tsx")),
    [],
    "a route-level loading.tsx flushes 200 before the body runs and hides real errors",
  );
});
