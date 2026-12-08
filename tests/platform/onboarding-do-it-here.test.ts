import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseClientCsv } from "../../lib/bulk-import-file";
import {
  FIRST_JOB_BRIEF_KEY,
  stashFirstJobBrief,
  takeFirstJobBrief,
} from "../../lib/first-job-brief";
import {
  buildOnboardingSnapshot,
  emptyStoredOnboardingProgress,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";
import {
  clientLinesToCsv,
  describeImport,
} from "../../components/onboarding/PasteClients";
import {
  KIT_ROLE,
  QUICK_RATE_ROLES,
  parseDollars,
} from "../../components/onboarding/QuickRateSetup";
import { RATE_CATALOG_STARTER } from "../../lib/rate-catalog-starter";

/**
 * Getting Started does the first-run work where the producer already is:
 * their own rates, the job in their words, and their client list. These pin
 * the parts that can go wrong quietly: a price the owner did not type, a
 * company name mangled on its way through CSV, a helper drawn for a viewer
 * whose write would come back 403, and a job description left behind in
 * storage to reappear on a later visit.
 */

const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function signals(overrides: Partial<OnboardingSignals> = {}): OnboardingSignals {
  return {
    workspaceConfigured: true,
    briefCount: 0,
    estimateCount: 0,
    acceptedEstimateCount: 0,
    personCount: 0,
    projectCount: 0,
    projectBudgetCount: 0,
    callSheetCount: 0,
    shootDayCount: 0,
    wrapPacketCount: 0,
    invoiceCount: 0,
    activeMemberCount: 1,
    rateEntryCount: 0,
    estimatorRateCardCount: 0,
    enabledIntegrationCount: 0,
    exampleProjectId: null,
    workspaceWritable: true,
    ...overrides,
  };
}

test("a rate is dollars the owner typed, above zero, and nothing else", () => {
  assert.equal(parseDollars("850"), 850);
  assert.equal(parseDollars("$1,250.50"), 1250.5);
  assert.equal(parseDollars("0"), null);
  assert.equal(parseDollars("-100"), null);
  assert.equal(parseDollars("12.345"), null);
  assert.equal(parseDollars("about 900"), null);
  assert.equal(parseDollars(""), null);
});

test("the quick rate rows use the rate catalog's own names", () => {
  const starterNames = new Set(RATE_CATALOG_STARTER.map((row) => row.name));
  for (const { role } of [...QUICK_RATE_ROLES, KIT_ROLE]) {
    assert.ok(starterNames.has(role), `${role} is not a starter name`);
  }
  // The form carries no amount of its own: every rate comes from an input.
  const form = code(readFileSync("components/onboarding/QuickRateSetup.tsx", "utf8"));
  assert.doesNotMatch(form, /useState\("\d/);
  assert.doesNotMatch(form, /rate:\s*\d/);
});

test("pasted client names survive the importer's CSV parser intact", () => {
  const { csv, count } = clientLinesToCsv(
    'Acme Foods\n\n  Smith, Jones & Co  \nThe "Big" Agency\nAcme Foods\n',
  );
  assert.equal(count, 3, "blank lines and repeats are dropped");
  const parsed = parseClientCsv(csv);
  const names = parsed.rows.map((row) => (row.kind === "ok" ? row.value.name : null));
  assert.deepEqual(names, ["Acme Foods", "Smith, Jones & Co", 'The "Big" Agency']);
});

test("the import result is told in the producer's words", () => {
  assert.equal(
    describeImport({ created: 2, updated: 1, invalid: 0, duplicate: 0, failed: 0 }),
    "Added 2 clients. 1 was already here. Pick one from the client list on any estimate.",
  );
  assert.match(
    describeImport({
      created: 0,
      updated: 0,
      invalid: 1,
      duplicate: 0,
      failed: 0,
      problems: [{ name: "Unassigned", reason: "That name is reserved." }],
    }),
    /1 skipped \(Unassigned: That name is reserved\.\)/,
  );
});

test("each helper is offered only to a viewer whose write would land", () => {
  const owner = buildOnboardingSnapshot(signals(), emptyStoredOnboardingProgress(), "OWNER");
  assert.deepEqual(owner.quickSetup, { rates: true, clients: true });

  const readOnly = buildOnboardingSnapshot(
    signals({ workspaceWritable: false }),
    emptyStoredOnboardingProgress(),
    "OWNER",
  );
  assert.deepEqual(readOnly.quickSetup, { rates: false, clients: false });

  const bidder = buildOnboardingSnapshot(
    signals(),
    emptyStoredOnboardingProgress(),
    "MEMBER",
    ["estimates"],
  );
  assert.equal(bidder.quickSetup.clients, false, "the importer is workspace-admin only");

  const stranger = buildOnboardingSnapshot(
    signals(),
    emptyStoredOnboardingProgress(),
    "MEMBER",
    [],
  );
  assert.deepEqual(stranger.quickSetup, { rates: false, clients: false });
});

test("the job description is handed over once and never left behind", () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as { window?: unknown };
  const previous = g.window;
  g.window = {
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  };
  try {
    assert.equal(stashFirstJobBrief("   "), false);
    assert.equal(stashFirstJobBrief("  Two-day spot in Dallas  "), true);
    assert.equal(store.get(FIRST_JOB_BRIEF_KEY), "Two-day spot in Dallas");
    assert.equal(takeFirstJobBrief(), "Two-day spot in Dallas");
    assert.equal(takeFirstJobBrief(), null, "a second visit opens blank");
  } finally {
    g.window = previous;
  }
});

test("the hand-off uses storage, never the URL, and never generates by itself", () => {
  const brief = code(readFileSync("components/onboarding/FirstJobBrief.tsx", "utf8"));
  assert.match(brief, /router\.push\("\/app\/estimator"\)/);
  assert.doesNotMatch(brief, /\?brief=|searchParams|encodeURIComponent/);

  const estimator = code(readFileSync("app/app/estimator/AppEstimatorClient.tsx", "utf8"));
  assert.match(estimator, /initialDescription=\{handedBrief \?\? undefined\}/);
  const panel = code(readFileSync("components/AIEstimatePanel.tsx", "utf8"));
  assert.match(panel, /useState\(initialDescription\)/);
});

test("the hub draws the helpers from the snapshot, in the card, not over it", () => {
  const hub = code(readFileSync("components/onboarding/OnboardingHub.tsx", "utf8"));
  assert.match(hub, /needsRateChoice && snapshot\.quickSetup\.rates/);
  assert.match(hub, /snapshot\.quickSetup\.clients && snapshot\.journeyActive/);
  assert.match(hub, /<QuickRateSetup/);
  assert.match(hub, /<FirstJobBrief \/>/);
  for (const file of [
    "components/onboarding/QuickRateSetup.tsx",
    "components/onboarding/FirstJobBrief.tsx",
    "components/onboarding/PasteClients.tsx",
  ]) {
    const source = code(readFileSync(file, "utf8"));
    assert.doesNotMatch(source, /\bfixed\b|\bz-\d|createPortal|Dialog|Modal/, file);
  }
});
