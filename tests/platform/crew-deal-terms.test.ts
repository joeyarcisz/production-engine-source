/**
 * Working terms on a crew line (lib/crew-deal-terms.ts): guaranteed hours,
 * when overtime and double time start and what they pay, per diem and
 * mileage. Null means the default rule, so an untouched line still states a
 * rule on its deal memo and can price a timecard later.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DealTermsPatchSchema,
  dealTermsError,
  formatDealTerms,
  formatOvertimeRule,
  mergeDealTerms,
  resolveDealTerms,
  type DealTermsColumns,
} from "../../lib/crew-deal-terms";
import {
  hydrateFromContext,
  resolveCrewPrefillContext,
  type ProjectFull,
  type Template,
} from "../../lib/document-creator-prefill";
import { startDatabase } from "./helpers/ephemeral-db";

const EMPTY: DealTermsColumns = {
  guaranteedHours: null,
  overtimeAfterHours: null,
  overtimeRatePercent: null,
  doubleTimeAfterHours: null,
  doubleTimeRatePercent: null,
  perDiemCents: null,
  mileageRateCents: null, mealPenaltyCents: null, mealPenaltyAfterHours: null,
};

test("an untouched line resolves to the 10-hour default: 1.5x after 10, 2x after 12", () => {
  const terms = resolveDealTerms(EMPTY);
  assert.equal(terms.guaranteedHours, 10);
  assert.equal(terms.overtimeAfterHours, 10);
  assert.equal(terms.overtimeRatePercent, 150);
  assert.equal(terms.doubleTimeAfterHours, 12);
  assert.equal(terms.doubleTimeRatePercent, 200);
  assert.equal(terms.usesDefaultRule, true);
  assert.equal(terms.perDiemCents, null);
});

test("a line's own terms win over the default, field by field", () => {
  const terms = resolveDealTerms({ ...EMPTY, guaranteedHours: 12, overtimeAfterHours: 12, doubleTimeAfterHours: 14 });
  assert.equal(terms.guaranteedHours, 12);
  assert.equal(terms.overtimeAfterHours, 12);
  assert.equal(terms.overtimeRatePercent, 150, "an unset rate still falls back");
  assert.equal(terms.doubleTimeAfterHours, 14);
  assert.equal(terms.usesDefaultRule, false);
});

test("a patch changes only the keys it names, and null puts one back to the default", () => {
  const saved = { ...EMPTY, overtimeAfterHours: 8, perDiemCents: 5000 };
  const merged = mergeDealTerms(saved, { overtimeAfterHours: null, mileageRateCents: 70 });
  assert.equal(merged.overtimeAfterHours, null);
  assert.equal(merged.perDiemCents, 5000);
  assert.equal(merged.mileageRateCents, 70);
});

test("the patch schema refuses fractional hours, sub-straight-time rates, negative money and unknown keys", () => {
  assert.equal(DealTermsPatchSchema.safeParse({ guaranteedHours: 10.5 }).success, false);
  assert.equal(DealTermsPatchSchema.safeParse({ overtimeRatePercent: 90 }).success, false);
  assert.equal(DealTermsPatchSchema.safeParse({ perDiemCents: -1 }).success, false);
  assert.equal(DealTermsPatchSchema.safeParse({ overtimeAfterHours: 25 }).success, false);
  assert.equal(DealTermsPatchSchema.safeParse({ tipCents: 100 }).success, false);
  assert.equal(DealTermsPatchSchema.safeParse({ guaranteedHours: 12, perDiemCents: null }).success, true);
});

test("double time must start after overtime and pay at least as much, checked on the merged terms", () => {
  assert.equal(dealTermsError(EMPTY), null);
  // Only overtime moved, but it now lands past the default double-time start.
  const merged = mergeDealTerms(EMPTY, { overtimeAfterHours: 12 });
  assert.match(dealTermsError(merged) ?? "", /Double time has to start after overtime/);
  assert.match(
    dealTermsError({ ...EMPTY, overtimeRatePercent: 200, doubleTimeRatePercent: 150 }) ?? "",
    /cannot pay less than overtime/,
  );
});

test("the terms paragraph states the rule, kit rental, per diem and mileage", () => {
  assert.equal(formatOvertimeRule(EMPTY), "1.5x after 10 hours, 2x after 12 hours");
  assert.equal(
    formatDealTerms({ ...EMPTY, guaranteedHours: 12, overtimeAfterHours: 12, doubleTimeAfterHours: 14, perDiemCents: 5000, mileageRateCents: 70 }, 15000),
    "12-hour day guaranteed. 1.5x after 12 hours, 2x after 14 hours. Kit rental $150.00 per day. Per diem $50.00 per day. Mileage $0.70 per mile.",
  );
  assert.equal(formatDealTerms(EMPTY, 0), "10-hour day guaranteed. 1.5x after 10 hours, 2x after 12 hours.");
});

const dealMemoTemplate: Template = {
  id: "tpl",
  name: "Crew Deal Memo",
  slug: "crew-deal-memo",
  category: "CREW",
  description: "",
  requiresSignature: true,
  isExternal: true,
  fieldSchema: { sections: [] } as unknown as Template["fieldSchema"],
  defaultValues: null,
};

function projectWith(line: ProjectFull["projectCrew"][number]): ProjectFull {
  return {
    id: "proj1",
    title: "Test Shoot",
    clientName: null,
    poNumber: null,
    startDate: null,
    endDate: null,
    contact: null,
    projectCrew: [line],
    callSheets: [],
    estimates: [],
  };
}

test("a deal memo opened from a crew line fills its Terms from that line's terms", () => {
  const project = projectWith({
    id: "pc1",
    crewMemberId: null,
    name: "Rosa Delgado",
    role: "Gaffer",
    dayRate: 850,
    kitFee: 150,
    guaranteedHours: 12,
    overtimeAfterHours: 12,
    doubleTimeAfterHours: 14,
    perDiemCents: 5000,
    crewMember: null,
  });
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [], "pc1", "");
  const hydrated = hydrateFromContext(dealMemoTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(
    hydrated.terms,
    "12-hour day guaranteed. 1.5x after 12 hours, 2x after 14 hours. Kit rental $150.00 per day. Per diem $50.00 per day.",
  );
  assert.equal(hydrated.overtimeTerms, "1.5x after 12 hours, 2x after 14 hours");
});

test("a line with no terms states the default rule, and terms the producer typed are kept", () => {
  const project = projectWith({ id: "pc1", crewMemberId: null, name: "Jordan", role: "PA", dayRate: 300, kitFee: null, crewMember: null });
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [], "pc1", "");
  const blank = hydrateFromContext(dealMemoTemplate, project, crewMember, projectCrewOverride, {});
  assert.equal(blank.terms, "10-hour day guaranteed. 1.5x after 10 hours, 2x after 12 hours.");
  const typed = hydrateFromContext(dealMemoTemplate, project, crewMember, projectCrewOverride, { terms: "Flat day, no OT." });
  assert.equal(typed.terms, "Flat day, no OT.");
});

test("the line's terms replace the directory-only first pass, but not terms the producer typed", () => {
  // DocumentCreator hydrates once from the directory record before the
  // project loads, then again once the roster line is known.
  const directory = { id: "cm1", name: "Rosa Delgado", email: null, phone: null, role: "Gaffer", dayRate: null, kitFee: null };
  const project = projectWith({
    id: "pc1",
    crewMemberId: "cm1",
    name: "Rosa Delgado",
    role: "Gaffer",
    dayRate: 850,
    kitFee: 150,
    overtimeAfterHours: 12,
    doubleTimeAfterHours: 14,
    crewMember: { id: "cm1", name: "Rosa Delgado", email: null, phone: null, role: "Gaffer" },
  });
  const firstPass = hydrateFromContext(dealMemoTemplate, null, directory, null, {});
  assert.equal(firstPass.terms, "10-hour day guaranteed. 1.5x after 10 hours, 2x after 12 hours.");
  const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(project, [directory], "pc1", "cm1");
  const secondPass = hydrateFromContext(dealMemoTemplate, project, crewMember, projectCrewOverride, firstPass);
  assert.equal(secondPass.terms, "10-hour day guaranteed. 1.5x after 12 hours, 2x after 14 hours. Kit rental $150.00 per day.");
  assert.equal(secondPass.overtimeTerms, "1.5x after 12 hours, 2x after 14 hours");

  const typed = hydrateFromContext(dealMemoTemplate, project, crewMember, projectCrewOverride, { ...firstPass, terms: "Flat day, no OT." });
  assert.equal(typed.terms, "Flat day, no OT.");
});

test("the crew line PATCH validates dealTerms and checks the cross-field rules on the merged terms", () => {
  const route = readFileSync("app/api/production/projects/[id]/crew/[crewId]/route.ts", "utf8");
  assert.match(route, /DealTermsPatchSchema\.safeParse\(body\.dealTerms\)/);
  assert.match(route, /const merged = mergeDealTerms\(existing, parsedTerms\.data\);\s*const termsError = dealTermsError\(merged\);/);
});

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("the terms are saved on the crew line and stay in their own workspace", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");

  const makeLine = async (slug: string) => {
    const tenant = await prisma.tenant.create({ data: { slug, name: slug } });
    return withTenant({ tenantId: tenant.id, writable: true, userId: "user_1" }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Client" } });
      const project = await prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
      const line = await prisma.projectCrew.create({
        data: { tenantId: tenant.id, projectId: project.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
      });
      return { tenantId: tenant.id, lineId: line.id };
    });
  };
  const a = await makeLine("deal-terms-a");
  const b = await makeLine("deal-terms-b");

  await withTenant({ tenantId: a.tenantId, writable: true, userId: "user_1" }, () =>
    prisma.projectCrew.update({
      where: { id: a.lineId },
      data: { guaranteedHours: 12, overtimeAfterHours: 12, doubleTimeAfterHours: 14, perDiemCents: 5000 },
    }),
  );

  const saved = await withTenant({ tenantId: a.tenantId, writable: false, userId: "user_1" }, () =>
    prisma.projectCrew.findFirst({ where: { id: a.lineId } }),
  );
  assert.equal(saved?.guaranteedHours, 12);
  assert.equal(saved?.perDiemCents, 5000);
  assert.equal(saved?.overtimeRatePercent, null, "an unset term stays null, meaning the default");

  const fromB = await withTenant({ tenantId: b.tenantId, writable: false, userId: "user_1" }, () =>
    prisma.projectCrew.findFirst({ where: { id: a.lineId } }),
  );
  assert.equal(fromB, null, "another workspace cannot read this line's terms");
  const other = await withTenant({ tenantId: b.tenantId, writable: false, userId: "user_1" }, () =>
    prisma.projectCrew.findFirst({ where: { id: b.lineId } }),
  );
  assert.equal(other?.guaranteedHours, null);
});

test("the deal memo states a meal penalty only when the line sets one", async () => {
  const { formatDealTerms } = await import("../../lib/crew-deal-terms");
  assert.doesNotMatch(formatDealTerms({}), /Meal penalty/);
  assert.match(formatDealTerms({ mealPenaltyCents: 2500 }), /Meal penalty \$25\.00 per half hour worked past 6 hours without a meal\./);
  assert.match(formatDealTerms({ mealPenaltyCents: 2500, mealPenaltyAfterHours: 5 }), /past 5 hours/);
});
