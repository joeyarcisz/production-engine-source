/**
 * A crew invoice is written against a BOOKING, not against a person.
 *
 * Four links open the document creator with crew context: two on the project
 * Crew tab, two on the wrap Crew Payment panel. All four passed
 * `crewMemberId` and nothing else, and both of the things that identifies are
 * wrong for the job:
 *
 *   AMBIGUOUS. Nothing stops a crew member being booked twice on one project.
 *   ProjectCrew has no unique on (projectId, crewMemberId), and two bookings is
 *   ordinary: a gaffer who also pre-lights, a DP who also operates, each with
 *   its own role and its own day rate. Given only the person,
 *   DocumentCreator resolves the booking with `projectCrew.find(pc =>
 *   pc.crewMemberId === crewMember.id)`, which takes whichever row came back
 *   first. The invoice prefills at a rate that may belong to the other job.
 *
 *   EMPTY. ProjectCrew.crewMemberId is nullable: a booking can be a plain name,
 *   role and rate with no CrewMember record behind it. Those links resolved to
 *   `crewMemberId=""`, no booking was found, and the memo opened with no name,
 *   no role and no rate, while the row the producer had just clicked held all
 *   four.
 *
 * DocumentCreator was already built for the fix. It reads `?projectCrewId=`,
 * and hydrateFromContext prefers the ProjectCrew override over the CrewMember
 * default on purpose ("per-project deal wins"). Nothing had ever sent the
 * parameter, so that whole branch was unreachable from the product.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

/** Every file that links a crew document from a booking row. */
const CREW_DOCUMENT_LINKS = [
  "app/app/production/projects/[id]/tabs/CrewTab.tsx",
  "components/admin/wrap/CrewPaymentPanel.tsx",
] as const;

/**
 * A repo-wide sweep, not a list: the rule has to bind the next call site
 * somebody adds, and a pinned pair of files cannot do that.
 */
const ALL_SOURCES = [
  ...CREW_DOCUMENT_LINKS,
  "app/app/production/projects/[id]/tabs/DocumentsTab.tsx",
  "app/app/production/projects/[id]/tabs/BudgetTab.tsx",
  "app/app/people/[id]/documents/page.tsx",
  "app/app/financials/invoices/page.tsx",
  "app/app/documents/templates/page.tsx",
  "components/admin/finance/ProjectInvoiceCreate.tsx",
  "components/admin/billing/BillingActionsCard.tsx",
  "components/documents/DocumentDashboard.tsx",
] as const;

/** Each `/app/documents/new?...` query string appearing in a source file. */
function documentLinkQueries(source: string): string[] {
  return [...source.matchAll(/\/app\/documents\/new\?([^`"']*)/g)].map(
    (hit) => hit[1],
  );
}

test("a crew document link names the booking, not just the person", () => {
  const offences: string[] = [];
  for (const file of ALL_SOURCES) {
    for (const query of documentLinkQueries(readFileSync(file, "utf8"))) {
      if (!query.includes("crewMemberId=")) continue;
      if (query.includes("projectCrewId=")) continue;
      offences.push(`${file}: ${query}`);
    }
  }
  assert.deepEqual(
    offences,
    [],
    `these open a crew document knowing only the person, so a crew member booked twice on the project gets whichever rate came back first, and a booking with no linked CrewMember gets nothing at all:\n${offences.join("\n")}`,
  );
});

test("the booking id is the row's own id, which always exists", () => {
  // crewMemberId is nullable and these links already cope with that
  // (`?? ""`). The ProjectCrew id never is, so it must not be sent
  // conditionally or the empty case is back.
  for (const file of CREW_DOCUMENT_LINKS) {
    const source = readFileSync(file, "utf8");
    for (const query of documentLinkQueries(source)) {
      if (!query.includes("projectCrewId=")) continue;
      assert.doesNotMatch(
        query,
        /projectCrewId=\$\{[^}]*\?\?/,
        `${file} must send the booking id unconditionally: ${query}`,
      );
    }
  }
});

test("the creator still reads the parameter and still prefers the booking", () => {
  const creator = readFileSync("components/documents/DocumentCreator.tsx", "utf8");
  assert.match(
    creator,
    /searchParams\.get\("projectCrewId"\)/,
    "DocumentCreator must keep reading ?projectCrewId=",
  );
  const prefill = readFileSync("lib/document-creator-prefill.ts", "utf8");
  // The line the whole fix rests on: a per-project deal beats the crew
  // member's standing rate. If this inverts, the links above stop mattering.
  assert.match(
    prefill,
    /const dayRate = projectCrewOverride\?\.dayRate \?\? crewMember\?\.dayRate/,
    "the ProjectCrew day rate must win over the CrewMember default",
  );
  assert.match(
    prefill,
    /const kitFee = projectCrewOverride\?\.kitFee \?\? crewMember\?\.kitFee/,
    "the ProjectCrew kit fee must win over the CrewMember default",
  );
  // and the booking's own name is what a row with no CrewMember has to offer.
  assert.match(
    prefill,
    /crewMember\?\.name \?\? projectCrewOverride\?\.name/,
    "an unlinked booking supplies the name, so the override must be read",
  );
});

test("nothing has quietly made a crew member unique per project", () => {
  // The ambiguity above is only real while two bookings are possible. If a
  // migration ever adds the unique, the first test still holds but its reason
  // changes, and this is where that gets noticed.
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(
    schema.indexOf("model ProjectCrew {"),
    schema.indexOf("}", schema.indexOf("model ProjectCrew {")),
  );
  assert.ok(model.length > 0, "ProjectCrew must exist");
  assert.doesNotMatch(model, /@@unique\(\[projectId, crewMemberId\]\)/);
  assert.match(
    model,
    /crewMemberId\s+String\?/,
    "a booking with no linked crew member is the second case this guards",
  );
});
