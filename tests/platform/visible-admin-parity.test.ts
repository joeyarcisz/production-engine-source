import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Crew Invoices renders the donor searchable status table", () => {
  const page = readFileSync("app/app/crew-invoices/page.tsx", "utf8");
  const component = readFileSync(
    "components/admin/CrewInvoiceList.tsx",
    "utf8",
  );
  // The list renders the serialized invoices. It also takes the add sheet's
  // access flags now, so match the tag and that prop rather than a bare
  // self-closing tag.
  assert.match(page, /<CrewInvoiceList\b[\s\S]*?invoices={serialized}/);
  assert.match(page, /lastEmailSentAt: true/);
  assert.match(page, /formData: true/);
  for (const marker of [
    "All Crew Invoices",
    "Search by name or role",
    "Invoice Status",
    "Doc Status",
    "Showing {filtered.length} of {invoices.length} invoices",
  ]) {
    assert.ok(component.includes(marker), `missing donor marker: ${marker}`);
  }
  assert.match(component, /href={`\/app\/crew\/\${inv\.crewMember\.id}`}/);
  assert.match(component, /href={`\/app\/documents\/\${inv\.document\.id}`}/);
});

test("Wrap restores real Project Money and Billing Actions", () => {
  const page = readFileSync(
    "app/app/production/projects/[id]/wrap/page.tsx",
    "utf8",
  );
  const money = readFileSync("components/admin/ProjectMoneyCard.tsx", "utf8");
  assert.match(page, /<ProjectMoneyCard projectId={project\.id} \/>/);
  assert.match(page, /<BillingActionsCard projectId={project\.id} \/>/);
  assert.doesNotMatch(page, /DeferredPanel/);
  assert.match(page, /dayRateCents === null \? null : crew\.dayRateCents \/ 100/);
  assert.match(page, /kitFeeCents === null \? null : crew\.kitFeeCents \/ 100/);
  for (const marker of [
    "Project Money",
    "Project Value",
    "Still Needs Billing",
    "Waiting on Payment",
    "Costs So Far",
    "Current Margin",
    "Cash Floated",
  ]) {
    assert.ok(money.includes(marker), `missing donor marker: ${marker}`);
  }
});

test("Person detail restores donor navigation and locked engagement rows", () => {
  const communication = readFileSync(
    "app/app/people/[id]/sections/ClientCommunicationSection.tsx",
    "utf8",
  );
  const relationship = readFileSync(
    "app/app/people/[id]/sections/ClientRelationshipSection.tsx",
    "utf8",
  );
  const history = readFileSync(
    "app/app/people/[id]/sections/ProjectHistorySection.tsx",
    "utf8",
  );
  const rates = readFileSync(
    "app/app/people/[id]/sections/StandingVsLockedSection.tsx",
    "utf8",
  );

  assert.match(communication, /href={`\/app\/pipeline\/\${opportunity\.id}`}/);
  assert.match(
    relationship,
    /href={`\/app\/pipeline\/new\?contactId=\${relationship\.contactId}`}/,
  );
  assert.match(relationship, /href={`\/app\/pipeline\/\${o\.id}`}/);
  assert.match(
    history,
    /href={`\/app\/production\/projects\/\${h\.projectId}`}/,
  );
  assert.match(rates, /prisma\.booking\.findMany/);
  assert.match(rates, /crewMemberId: { in: crewMembers\.map/);
  assert.match(rates, /lockedRateCents: b\.rateCents!/);
  assert.doesNotMatch(
    rates,
    /locked-side rows come from Booking, which\s+lands with Projects/,
  );
});
