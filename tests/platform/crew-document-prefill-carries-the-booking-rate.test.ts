/**
 * crew-document-links-name-the-booking.test.ts proves the link now sends
 * ?projectCrewId=, and it pins two lines of hydrateFromContext by source
 * text (the ProjectCrew override beats the CrewMember default). Neither
 * test calls hydrateFromContext. This one does: it runs the same two
 * functions DocumentCreator.tsx calls in its "re-hydrate the form" effect
 * (resolveCrewPrefillContext, then hydrateFromContext) and asserts on the
 * values that land in the form, so a change to the prefill's actual
 * behavior fails here even if the source text it was pinned against is
 * untouched.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  hydrateFromContext,
  resolveCrewPrefillContext,
  withCrewInvoiceTotal,
  type Template,
  type ProjectFull,
  type ProjectCrewEntry,
  type CrewMember,
} from "../../lib/document-creator-prefill";

const crewInvoiceTemplate: Template = {
  id: "tpl",
  name: "Crew Invoice",
  slug: "crew-invoice",
  category: "FINANCIAL",
  description: "",
  requiresSignature: true,
  isExternal: true,
  fieldSchema: { sections: [] } as unknown as Template["fieldSchema"],
  defaultValues: null,
};

const crewDealMemoTemplate: Template = {
  ...crewInvoiceTemplate,
  name: "Crew Deal Memo",
  slug: "crew-deal-memo",
};

// Directory default: Grip at $600/day, $50 kit. The bookings below deal a
// different rate for the same person, which must win.
const samDirectory: CrewMember = {
  id: "cm1",
  name: "Sam Grip",
  email: null,
  phone: null,
  role: "Grip",
  dayRate: 600,
  kitFee: 50,
};

// A second directory member with no booking on this project at all, used
// to prove an unknown booking id does not fall back to anyone else's rate.
const alexDirectory: CrewMember = {
  id: "cm2",
  name: "Alex Sound",
  email: null,
  phone: null,
  role: "Sound Mixer",
  dayRate: 600,
  kitFee: 0,
};

// Sam booked as Gaffer at $850/day plus $150 kit.
const pc1: ProjectCrewEntry = {
  id: "pc1",
  crewMemberId: "cm1",
  name: "Sam Grip",
  role: "Gaffer",
  dayRate: 850,
  kitFee: 150,
  crewMember: { id: "cm1", name: "Sam Grip", email: null, phone: null, role: "Grip" },
};

// The same person, booked a second time on the same project as Best Boy.
const pc2: ProjectCrewEntry = {
  id: "pc2",
  crewMemberId: "cm1",
  name: "Sam Grip",
  role: "Best Boy",
  dayRate: 700,
  kitFee: 100,
  crewMember: { id: "cm1", name: "Sam Grip", email: null, phone: null, role: "Grip" },
};

// A booking with no linked CrewMember at all: a plain name, role and rate.
const pc3: ProjectCrewEntry = {
  id: "pc3",
  crewMemberId: null,
  name: "Jordan Unlinked",
  role: "PA",
  dayRate: 300,
  kitFee: 0,
  crewMember: null,
};

function makeProject(): ProjectFull {
  return {
    id: "proj1",
    title: "Test Shoot",
    clientName: null,
    poNumber: null,
    startDate: null,
    endDate: null,
    contact: null,
    projectCrew: [pc1, pc2, pc3],
    callSheets: [
      { id: "cs1", shootDate: "2026-10-01T00:00:00.000Z", crewCalls: [{ crewMemberId: "cm1" }] },
      { id: "cs2", shootDate: "2026-10-02T00:00:00.000Z", crewCalls: [{ crewMemberId: "cm1" }] },
    ],
    estimates: [],
  };
}

test("a crew invoice opened from a booking prefills the booking's role and rate, not the directory default", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [samDirectory], "pc1", "cm1");
  const hydrated = withCrewInvoiceTotal(
    crewInvoiceTemplate,
    hydrateFromContext(crewInvoiceTemplate, project, crewMember, projectCrewOverride, {}),
  );
  assert.equal(hydrated.role, "Gaffer");
  assert.equal(hydrated.dayRate, 850);
  assert.equal(hydrated.kitFee, 150);
  assert.equal(hydrated.crewName, "Sam Grip");
  assert.equal(hydrated.daysWorked, 2);
  assert.equal(hydrated.totalPayment, 2 * (850 + 150));
});

test("the same person booked twice prefills the clicked booking, not the other one", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [samDirectory], "pc2", "cm1");
  const hydrated = hydrateFromContext(crewInvoiceTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(hydrated.role, "Best Boy");
  assert.equal(hydrated.dayRate, 700);
  assert.equal(hydrated.kitFee, 100);
  assert.notEqual(hydrated.role, pc1.role);
  assert.notEqual(hydrated.dayRate, pc1.dayRate);
});

test("a booking with no linked crew member supplies its own name, role and rate", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [samDirectory], "pc3", "");
  assert.equal(crewMember, null);
  const hydrated = hydrateFromContext(crewInvoiceTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(hydrated.crewName, "Jordan Unlinked");
  assert.equal(hydrated.role, "PA");
  assert.equal(hydrated.dayRate, 300);
});

test("an unknown booking id is ignored: with a crew member it falls back to the directory rate, never someone else's booking", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(
    project,
    [samDirectory, alexDirectory],
    "not-a-real-booking-id",
    "cm2",
  );
  assert.equal(projectCrewOverride, null, "alex has no booking on this project, so no fallback booking should resolve");
  const hydrated = hydrateFromContext(crewInvoiceTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(hydrated.role, "Sound Mixer");
  assert.equal(hydrated.dayRate, 600);
  assert.notEqual(hydrated.dayRate, pc1.dayRate);
  assert.notEqual(hydrated.dayRate, pc2.dayRate);
});

test("an unknown booking id with no crew member leaves role and rate empty", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(
    project,
    [samDirectory, alexDirectory],
    "not-a-real-booking-id",
    "",
  );
  assert.equal(crewMember, null);
  assert.equal(projectCrewOverride, null);
  const hydrated = hydrateFromContext(crewInvoiceTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(hydrated.dayRate, undefined);
  assert.equal(hydrated.role, undefined);
});

test("a crew deal memo opened from a booking sets rate to the booking's day rate", () => {
  const project = makeProject();
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [samDirectory], "pc1", "cm1");
  const hydrated = hydrateFromContext(crewDealMemoTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(hydrated.rate, 850);
});

test("the project API maps ProjectCrew rate cents to the dollar values the prefill reads", () => {
  // Fixtures above use dollar values from round cents (85000 cents is $850,
  // 15000 cents is $150), so this ties the database's cents to the form's
  // dollars: if either mapping line changes, this test names the exact spot.
  const route = readFileSync("app/api/production/projects/[id]/route.ts", "utf8");
  assert.match(
    route,
    /dayRate:\s*pc\.dayRateCents\s*!=\s*null\s*\?\s*pc\.dayRateCents\s*\/\s*100\s*:\s*null/,
    "the day rate mapping (cents to dollars) must still read pc.dayRateCents",
  );
  assert.match(
    route,
    /kitFee:\s*pc\.kitFeeCents\s*!=\s*null\s*\?\s*pc\.kitFeeCents\s*\/\s*100\s*:\s*null/,
    "the kit fee mapping (cents to dollars) must still read pc.kitFeeCents",
  );
});

test("the creator still prefills through these two functions", () => {
  // Everything above is only worth something while the form is filled by the
  // functions it exercises. If DocumentCreator stops calling them, say so here.
  const creator = readFileSync("components/documents/DocumentCreator.tsx", "utf8");
  assert.match(creator, /resolveCrewPrefillContext\(\s*selectedProject,\s*crewList,\s*projectCrewId,\s*crewMemberId,?\s*\)/);
  assert.match(creator, /hydrateFromContext\(\s*selectedTemplate,\s*selectedProject,\s*crewMember,\s*projectCrewOverride,/);
});
