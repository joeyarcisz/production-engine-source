import { test } from "node:test";
import assert from "node:assert/strict";

import {
  deriveDealLifecycle,
  type DeriveBriefInput,
  type DeriveEstimate,
} from "../../lib/project-engine/lifecycle";

/**
 * The "Brief and estimate have different names" flag compares like with like:
 * the brief's client company with the estimate's client company, and the
 * brief's contact person with the estimate's contact person.
 *
 * It used to compare the brief's client company with the estimate's contact
 * person. Those never match, so every bid with both filled in was flagged,
 * including all four example jobs that every new workspace starts with.
 */

const NOW = new Date("2026-12-08T12:00:00.000Z");

function estimate(overrides: Partial<DeriveEstimate> = {}): DeriveEstimate {
  return {
    estimateNumber: "EST-1",
    status: "SENT",
    validUntil: null,
    totalCents: 11_800_000,
    clientName: "Harbor & Pine Coffee",
    contactName: "Priya Shah",
    ...overrides,
  };
}

function brief(est: DeriveEstimate, overrides: Partial<DeriveBriefInput> = {}): DeriveBriefInput {
  return {
    status: "priced",
    projectId: null,
    clientName: "Harbor & Pine Coffee",
    contactName: "Priya Shah",
    hasScopeSnapshot: true,
    scenarios: [{ label: "A", totalCents: est.totalCents, estimate: est }],
    project: null,
    ...overrides,
  };
}

const hasDrift = (input: DeriveBriefInput) =>
  deriveDealLifecycle(input, NOW).flags.some((f) => f.code === "name-drift");

test("a client company and a contact person are not compared with each other", () => {
  assert.equal(hasDrift(brief(estimate())), false);
  // The old misfire exactly: the brief names only the company, the estimate
  // is addressed to a person at that same company.
  assert.equal(hasDrift(brief(estimate(), { contactName: null })), false);
});

test("a different client company on the estimate is drift", () => {
  assert.equal(hasDrift(brief(estimate({ clientName: "Harbor & Pine Roasters" }))), true);
});

test("a different contact person on the estimate is drift", () => {
  assert.equal(hasDrift(brief(estimate({ contactName: "Reggie Vance" }))), true);
});

test("case and surrounding spaces do not count as drift", () => {
  assert.equal(
    hasDrift(brief(estimate({ clientName: "  harbor & pine coffee ", contactName: "PRIYA SHAH" }))),
    false,
  );
});

test("a name missing on either side is not drift", () => {
  assert.equal(hasDrift(brief(estimate({ clientName: null, contactName: null }))), false);
  assert.equal(hasDrift(brief(estimate(), { clientName: null, contactName: null })), false);
});

test("a data-quality note in the client name still flags", () => {
  assert.equal(
    hasDrift(brief(estimate(), { clientName: "Logan's Ranch (note: confirm correct name)" })),
    true,
  );
});
