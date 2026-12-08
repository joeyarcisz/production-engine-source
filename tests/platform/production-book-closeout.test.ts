import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  productionBookBudgetShape,
  productionBookCinematographyShape,
} from "../../lib/production-book-loader";

test("production book budget boundary preserves exact cents and basis points", () => {
  const shaped = productionBookBudgetShape({
    id: "budget-1",
    tenantId: "tenant-1",
    projectId: "project-1",
    notes: null,
    contingencyBps: 333,
    insuranceBps: 125,
    productionFeeBps: 750,
    contractedBaseCents: null,
    agencyFeeBps: null,
    agencyFeeCents: null,
    internalBudgetCents: null,
    billingTermsJson: null,
    marginTargetBps: null,
    createdAt: new Date("2026-07-01T00:00:00Z"),
    updatedAt: new Date("2026-07-01T00:00:00Z"),
    lineItems: [{
      id: "line-1",
      tenantId: "tenant-1",
      budgetId: "budget-1",
      category: "A",
      description: "Camera",
      unitRateCents: 10_001,
      rateType: "DAY",
      quantity: { toString: () => "1.5" },
      days: { toString: () => "2" },
      overtimeRateCents: 2_501,
      overtimeHours: { toString: () => "0.5" },
      markupBps: 1_250,
      actualCents: 31_111,
      notes: null,
      sortOrder: 0,
      sourceProjectCrewId: null,
      createdAt: new Date("2026-07-01T00:00:00Z"),
      updatedAt: new Date("2026-07-01T00:00:00Z"),
    }],
  } as never);
  assert.ok(shaped);
  assert.equal(shaped.lineItems[0]?.amountCents, 35_864);
  assert.equal(shaped.lineItems[0]?.amount, 358.64);
  assert.equal(shaped.lineItems[0]?.actualAmount, 311.11);
  assert.equal(shaped.contingencyPercent, 3.33);
  assert.equal(shaped.grandTotalCents, 40_196);
  assert.equal(shaped.grandTotal, 401.96);
});

test("cinematography JSON is normalized into both book render contracts", () => {
  const shaped = productionBookCinematographyShape([{
    id: "plan-1",
    tenantId: "tenant-1",
    projectId: "project-1",
    title: "Night exterior",
    status: "ACTIVE",
    activeVersionId: "version-2",
    shareToken: null,
    shareExpiresAt: null,
    shareRevokedAt: null,
    createdAt: new Date("2026-07-01T00:00:00Z"),
    updatedAt: new Date("2026-07-02T00:00:00Z"),
    versions: [{
      id: "version-2", tenantId: "tenant-1", planId: "plan-1", version: 2,
      content: { look: "Cool moonlight", cameraAndLensing: "Alexa 35, primes", lighting: "Condor backlight", audience: "client", needsDpConfirmation: true },
      createdAt: new Date("2026-07-02T00:00:00Z"),
    }],
    actions: [], gearSuggestions: [], notes: [],
  }] as never);
  assert.equal(shaped[0]?.currentVersion, 2);
  assert.equal(shaped[0]?.audience, "client");
  assert.equal(shaped[0]?.needsDpConfirmation, true);
  assert.equal(shaped[0]?.versions[0]?.cameraAndLensing, "Alexa 35, primes");
});

test("production book loaders restore all closeout relations without weakening public scope", () => {
  const loader = readFileSync("lib/production-book-loader.ts", "utf8");
  const page = readFileSync("app/app/production/projects/[id]/book/page.tsx", "utf8");
  const view = readFileSync("app/app/production/projects/[id]/book/ProductionBookView.tsx", "utf8");
  const printable = readFileSync("components/production-book/ProductionBook.tsx", "utf8");
  const publicPage = readFileSync("app/book/[token]/page.tsx", "utf8");
  for (const relation of ["projectLocations", "projectEquipments", "cinematographyPlans", "productionBudgets"]) {
    assert.match(loader, new RegExp(relation));
    assert.match(page, new RegExp(relation));
  }
  assert.match(publicPage, /resolveProjectBookToken/);
  assert.match(publicPage, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  assert.match(publicPage, /const includeBudget = false/);
  assert.match(view, /Open Budget/);
  assert.match(view, /Open Locations/);
  assert.match(view, /Open Cinematography/);
  assert.doesNotMatch(`${loader}\n${page}\n${printable}`, /CLONE-NOTE \(module [45] deferred\)/);
});
