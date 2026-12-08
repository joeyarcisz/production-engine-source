/**
 * CI-only: seed two fully isolated tenants (A and B) so the Playwright
 * two-tenant isolation spec can execute for real instead of skipping.
 *
 *   tsx scripts/seed-e2e-tenants.ts --out test-results/e2e-seed.json
 *
 * Each tenant gets its own workspace login plus distinct, assertable records:
 * a Client, a Person + Contact, a Project, and an Estimate carrying a
 * different money value. Every marker string is unique to its tenant, so
 * "tenant A's page must not contain tenant B's marker" is a real assertion
 * rather than a tautology.
 *
 * SAFETY: this script writes application rows and MUST never touch a
 * production database. It refuses to run unless the configured Postgres host
 * is loopback (the CI service container, or a local QA database). There is no
 * override flag on purpose.
 *
 * Tenant/user creation goes through provisionUser() in scripts/provision-user.ts
 * (the one sanctioned path), so CI cannot drift from how real workspaces are
 * made. The per-tenant records are written through the SCOPED prisma client
 * inside withTenant(), which means the seed itself exercises the same
 * tenant-stamping extension the product relies on.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { prismaUnsafe } from "../lib/prisma";
import { prisma } from "../lib/prisma";
import { mutateOnboardingProgress } from "../lib/onboarding";
import { withTenant } from "../lib/tenant-context";
import { provisionUser } from "./provision-user";

/** Enough one-shot approval tokens for every parallel Playwright worker. */
const CONSUMABLE_TOKEN_COUNT = 8;
/** Separate pools keep approve, revise, and comment mutations from racing. */
const REVISION_TOKEN_COUNT = 8;
const COMMENT_TOKEN_COUNT = 8;

const T018_JOURNEY_SLOTS = [
  "desktop-chromium",
  "mobile-chromium",
  "manual",
] as const;

const T018_MESSY_BRIEF = [
  "ok so we need like a video for the product launch?? 2 days maybe 3,",
  "CEO interview plus b-roll at the Dallas office, some product shots on white,",
  "needs color + light motion gfx, deliver a 2 min hero and 3 social cuts,",
  "budget is 'whatever is reasonable' per the client email.",
].join(" ");

/**
 * Shoot-day subjects are CONSUMED, not read: the spec approves the hot cost
 * and resolves the issue. One row shared across the browser projects would let
 * whichever ran first take it and leave the next one asserting on an already
 * approved cost. Same reasoning, and the same pool size, as the approval
 * tokens above.
 */
const SHOOT_SUBJECT_COUNT = 8;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0"]);

/**
 * Fail closed on anything that is not obviously an ephemeral test database.
 * A misconfigured CI job that inherited a Neon URL must abort, not seed.
 */
function assertEphemeralDatabase(): string {
  const raw =
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    "";
  if (!raw) {
    throw new Error(
      "No database URL configured (POSTGRES_PRISMA_URL / POSTGRES_URL_NON_POOLING / DATABASE_URL)."
    );
  }
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    throw new Error("Database URL is not parseable; refusing to seed.");
  }
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Refusing to seed e2e tenants against host "${host}". ` +
        "This script only runs against a loopback database (the CI postgres service " +
        "container or a local QA instance). Never point it at production."
    );
  }
  return host;
}

/**
 * Distinct on purpose. Every marker is a string that cannot appear in the
 * other tenant's data by accident, and cannot appear in shipped UI chrome.
 */
const FIXTURES = {
  a: {
    tenantSlug: "e2e-tenant-a",
    tenantName: "Aperture Field Unit ZZA",
    email: "e2e-tenant-a@example.invalid",
    userName: "Avery Aperture ZZA",
    market: "DFW",
    docPrefix: "ZZA",
    clientName: "Northwind Beverage ZZA",
    personName: "Avery Northwind ZZA",
    contactCompany: "Northwind Beverage ZZA",
    projectName: "Northwind Launch Film ZZA",
    estimateTitle: "Northwind Two-Day Commercial ZZA",
    estimateNumber: "ZZA-2026-001",
    totalCents: 1_234_567,
    vendorName: "Aperture Grip Supply ZZA",
    castName: "Casey Aperture ZZA",
    hotCostLabel: "Aperture grip overtime ZZA",
    setIssueTitle: "Aperture rigging point over talent ZZA",
  },
  b: {
    tenantSlug: "e2e-tenant-b",
    tenantName: "Borealis Motion Works ZZB",
    email: "e2e-tenant-b@example.invalid",
    userName: "Blair Borealis ZZB",
    market: "ATL",
    docPrefix: "ZZB",
    clientName: "Vantage Athletics ZZB",
    personName: "Blair Vantage ZZB",
    contactCompany: "Vantage Athletics ZZB",
    projectName: "Vantage Launch Film ZZB",
    estimateTitle: "Vantage Two-Day Commercial ZZB",
    estimateNumber: "ZZB-2026-001",
    totalCents: 7_654_321,
    vendorName: "Borealis Grip Supply ZZB",
    castName: "Blake Borealis ZZB",
    hotCostLabel: "Borealis grip overtime ZZB",
    setIssueTitle: "Borealis rigging point over talent ZZB",
  },
};

type Fixture = (typeof FIXTURES)["a"] | (typeof FIXTURES)["b"];

/**
 * Closed pipeline history, spread across the three terminal stages.
 *
 * Thirty rows against a window of twenty-five: the point is that the board's
 * per-stage counts have to come from somewhere other than the rows it loaded.
 * Titles are fixed so the seed stays idempotent across reruns, and prefixed
 * per tenant so the isolation spec can still tell the two workspaces apart.
 */
const CLOSED_OPPORTUNITY_SEEDS: Array<{
  title: string;
  stage: "WON" | "LOST" | "DEFERRED";
}> = [
  ...Array.from({ length: 14 }, (_, index) => ({
    title: `Closed won ${String(index + 1).padStart(2, "0")}`,
    stage: "WON" as const,
  })),
  ...Array.from({ length: 12 }, (_, index) => ({
    title: `Closed lost ${String(index + 1).padStart(2, "0")}`,
    stage: "LOST" as const,
  })),
  ...Array.from({ length: 4 }, (_, index) => ({
    title: `Closed deferred ${String(index + 1).padStart(2, "0")}`,
    stage: "DEFERRED" as const,
  })),
];

/** What the board loads by default; kept in step with app/app/pipeline. */
export const E2E_CLOSED_OPPORTUNITY_TOTAL = CLOSED_OPPORTUNITY_SEEDS.length;

/** One worker's private pair of consumable shoot-day subjects. */
export interface SeededShootSubject {
  hotCostId: string;
  hotCostLabel: string;
  setIssueId: string;
  setIssueTitle: string;
  approvalHoldId: string;
}

export interface SeededTenant {
  tenantId: string;
  userId: string;
  tenantSlug: string;
  tenantName: string;
  email: string;
  password: string;
  clientId: string;
  clientName: string;
  personId: string;
  personName: string;
  contactId: string;
  projectId: string;
  projectName: string;
  estimateId: string;
  estimateTitle: string;
  estimateNumber: string;
  /** A terminal-status estimate, for the status-reachability spec. */
  declinedEstimateId: string;
  declinedEstimateNumber: string;
  totalCents: number;
  /**
   * Detail-route subjects. These exist so the status-code spec can ask a
   * signed-in tenant for ANOTHER tenant's real id on every detail route that
   * resolves existence server-side, and get the same 404 a bogus id gets.
   */
  vendorId: string;
  vendorName: string;
  documentId: string;
  castMemberId: string;
  /**
   * An in-progress shoot day carrying, per parallel worker, one unapproved
   * hot cost and one open safety-critical issue with its ApprovalHold. These
   * are the two states a producer could enter and not leave before #165; the
   * spec drives the real controls against them.
   */
  dprId: string;
  shootSubjects: SeededShootSubject[];
  /** Public 64-hex canonical Estimate.viewToken fixtures. */
  approvalTokens: SeededApprovalTokens;
  /** Named, non-racing paid-beta journeys. Present on tenant A only. */
  t018Journeys?: SeededT018Journey[];
}

export type SeededT018JourneySlot = (typeof T018_JOURNEY_SLOTS)[number];

export interface SeededT018Journey {
  slot: SeededT018JourneySlot;
  briefId: string;
  entryToken: string;
  optionTokens: Record<"A" | "B" | "C", string>;
  estimateIds: Record<"A" | "B" | "C", string>;
  expected: {
    totals: Record<"A" | "B" | "C", number>;
    acceptedLabel: "B";
  };
}

/**
 * The decision-link surface reads canonical Estimate.viewToken values. Legacy
 * ApprovalToken rows remain compatibility-only and are intentionally absent
 * from the paid-beta fixture.
 */
export interface SeededApprovalTokens {
  /** Read-only canonical SENT estimate used for cross-tenant rendering. */
  pending: string;
  /** Canonical SENT estimate with an expiry in the past. */
  expired: string;
  /** Canonical ARCHIVED estimate, which renders the closed surface. */
  revoked: string;
  /**
   * One-shot tokens for the test that actually APPROVES. Playwright runs the
   * browser projects in parallel workers against one database, so a single
   * shared token would be consumed by whichever project got there first and
   * the other would fail on an already-approved estimate. Each worker takes
   * its own by index.
   */
  consumable: string[];
  /** One canonical open option set per revision-mutating browser worker. */
  revisable: string[];
  /** One canonical open option set per comment-mutating browser worker. */
  commentable: string[];
}

export interface SeedFixtureFile {
  seededAt: string;
  a: SeededTenant;
  b: SeededTenant;
}

function password(fixture: Fixture): string {
  // Obviously test-only, and deterministic so a re-run is idempotent (a
  // rotation would bump tokenVersion and invalidate saved storage state).
  return `e2e-${fixture.tenantSlug}-not-a-real-secret`;
}

async function seedTenant(fixture: Fixture): Promise<SeededTenant> {
  const provisioned = await provisionUser({
    email: fixture.email,
    tenantSlug: fixture.tenantSlug,
    tenantName: fixture.tenantName,
    name: fixture.userName,
    role: "OWNER",
    market: fixture.market,
    docPrefix: fixture.docPrefix,
    password: password(fixture),
    // ACTIVE so the billing write gate does not block the workspace surfaces
    // the isolation spec walks.
    billingStatus: "ACTIVE",
  });

  // Everything below runs through the SCOPED client inside the tenant's own
  // AsyncLocalStorage scope: the extension stamps tenantId, so a seed that
  // forgot to isolate would fail here rather than silently cross tenants.
  const records = await withTenant(
    { tenantId: provisioned.tenantId, userId: provisioned.userId, role: "OWNER", writable: true },
    async () => {
      const existingClient = await prisma.client.findFirst({
        where: { name: fixture.clientName },
        select: { id: true },
      });
      const client =
        existingClient ??
        (await prisma.client.create({
          data: {
            tenantId: provisioned.tenantId,
            name: fixture.clientName,
            lifetimePaidCents: fixture.totalCents,
          },
          select: { id: true },
        }));

      const existingPerson = await prisma.person.findFirst({
        where: { displayName: fixture.personName },
        select: { id: true },
      });
      const person =
        existingPerson ??
        (await prisma.person.create({
          data: {
            tenantId: provisioned.tenantId,
            displayName: fixture.personName,
            primaryEmail: `${fixture.tenantSlug}-contact@example.invalid`,
          },
          select: { id: true },
        }));

      const existingContact = await prisma.contact.findFirst({
        where: { name: fixture.personName },
        select: { id: true },
      });
      const contact =
        existingContact ??
        (await prisma.contact.create({
          data: {
            tenantId: provisioned.tenantId,
            name: fixture.personName,
            company: fixture.contactCompany,
            personId: person.id,
            clientId: client.id,
          },
          select: { id: true },
        }));

      const existingProject = await prisma.project.findFirst({
        where: { name: fixture.projectName },
        select: { id: true },
      });
      const project =
        existingProject ??
        (await prisma.project.create({
          data: {
            tenantId: provisioned.tenantId,
            name: fixture.projectName,
            clientId: client.id,
            contactId: contact.id,
          },
          select: { id: true },
        }));

      const existingEstimate = await prisma.estimate.findFirst({
        where: { title: fixture.estimateTitle },
        select: { id: true },
      });
      const estimate =
        existingEstimate ??
        (await prisma.estimate.create({
          data: {
            tenantId: provisioned.tenantId,
            title: fixture.estimateTitle,
            estimateNumber: fixture.estimateNumber,
            clientId: client.id,
            contactId: contact.id,
            projectId: project.id,
            totalCents: fixture.totalCents,
          },
          select: { id: true },
        }));

      // Scenario paths on an estimate. The decision surface renders one
      // <article> per scenario with an "Approve <label>" button, and the
      // client-link specs assert at least one is offered.
      const addScenarios = async (targetEstimateId: string) => {
        const scenarioSeeds = [
          { key: "low", name: "Minimum", multiplier: 0.8 },
          { key: "base", name: "Right", multiplier: 1 },
          { key: "high", name: "Premium", multiplier: 1.35 },
        ];
        for (const [index, scenario] of scenarioSeeds.entries()) {
          const totalCents = Math.round(fixture.totalCents * scenario.multiplier);
          const existing = await prisma.estimateScenario.findFirst({
            where: { estimateId: targetEstimateId, key: scenario.key },
            select: { id: true },
          });
          if (existing) continue;
          await prisma.estimateScenario.create({
            data: {
              tenantId: provisioned.tenantId,
              estimateId: targetEstimateId,
              key: scenario.key,
              name: scenario.name,
              subtotalCents: totalCents,
              totalCents,
              lineItems: [
                {
                  name: `${fixture.docPrefix} Director/DP day`,
                  category: "CREW",
                  department: "Camera",
                  rateType: "DAY",
                  quantity: 1,
                  days: 2 + index,
                  unitRateCents: Math.round(totalCents / (2 + index)),
                  percentBps: null,
                  lineTotalCents: totalCents,
                  notes: null,
                },
              ],
              assumptions: [`${fixture.tenantName} seeded scenario`],
              warnings: [],
            },
          });
        }
      };
      await addScenarios(estimate.id);

      // Canonical client-decision fixtures. Each mutating browser worker gets
      // its own Brief -> BidScenario -> Estimate.viewToken set, so approval,
      // revision, and comment tests cannot race one another. Legacy
      // ApprovalToken rows are deliberately not beta proof.
      const makeToken = () => randomBytes(32).toString("hex");
      const runKey = randomBytes(4).toString("hex");
      const hour = 60 * 60 * 1000;
      const future = () => new Date(Date.now() + 30 * 24 * hour);

      async function createCanonicalOptionSet(input: {
        key: string;
        labels?: Array<"A" | "B" | "C">;
        status?: "SENT" | "ARCHIVED";
        expiresAt?: Date;
      }): Promise<string> {
        const labels = input.labels ?? ["B"];
        const brief = await prisma.brief.create({
          data: {
            tenantId: provisioned.tenantId,
            clientId: client.id,
            contactId: contact.id,
            title: `${fixture.docPrefix} e2e client options ${input.key} ${runKey}`,
            rawText: "Seeded canonical client decision fixture.",
            source: "CHAT",
          },
          select: { id: true },
        });

        const tokens = new Map<"A" | "B" | "C", string>();
        for (const [index, label] of labels.entries()) {
          const token = makeToken();
          const totalCents = fixture.totalCents + index * 100_000;
          const seededEstimate = await prisma.estimate.create({
            data: {
              tenantId: provisioned.tenantId,
              briefId: brief.id,
              clientId: client.id,
              contactId: contact.id,
              estimateNumber: `${fixture.docPrefix}-${runKey}-${input.key}-${label}`,
              title: `${fixture.estimateTitle} ${input.key} ${label}`,
              status: input.status ?? "SENT",
              totalCents,
              viewToken: token,
              viewTokenExpiresAt: input.expiresAt ?? future(),
              lineItems: {
                create: {
                  tenantId: provisioned.tenantId,
                  name: `${fixture.docPrefix} production package`,
                  category: "CREW",
                  department: "Production",
                  rateType: "FLAT",
                  quantity: 1,
                  days: 1,
                  unitRateCents: totalCents,
                  lineTotalCents: totalCents,
                  sortOrder: 0,
                },
              },
              snapshots: {
                create: {
                  tenantId: provisioned.tenantId,
                  version: 1,
                  reason: "GENERATED",
                  payload: { fixture: input.key, scenario: label },
                },
              },
            },
            select: { id: true },
          });
          await prisma.bidScenario.create({
            data: {
              tenantId: provisioned.tenantId,
              briefId: brief.id,
              label,
              title: label === "A" ? "Lean" : label === "B" ? "Recommended" : "Full",
              description: `${label} reviewed option`,
              estimateId: seededEstimate.id,
              totalCents,
            },
          });
          tokens.set(label, token);
        }
        return tokens.get("B") ?? tokens.get(labels[0]!)!;
      }

      await prisma.approvalToken.deleteMany({ where: { estimateId: estimate.id } });
      const approvalTokens: SeededApprovalTokens = {
        pending: await createCanonicalOptionSet({
          key: "pending",
          labels: ["A", "B", "C"],
        }),
        expired: await createCanonicalOptionSet({
          key: "expired",
          expiresAt: new Date(Date.now() - 24 * hour),
        }),
        revoked: await createCanonicalOptionSet({
          key: "closed",
          status: "ARCHIVED",
        }),
        consumable: [],
        revisable: [],
        commentable: [],
      };
      for (let index = 0; index < CONSUMABLE_TOKEN_COUNT; index += 1) {
        approvalTokens.consumable.push(
          await createCanonicalOptionSet({ key: `approve-${index + 1}` }),
        );
      }
      for (let index = 0; index < REVISION_TOKEN_COUNT; index += 1) {
        approvalTokens.revisable.push(
          await createCanonicalOptionSet({ key: `revise-${index + 1}` }),
        );
      }
      for (let index = 0; index < COMMENT_TOKEN_COUNT; index += 1) {
        approvalTokens.commentable.push(
          await createCanonicalOptionSet({ key: `comment-${index + 1}` }),
        );
      }

      async function createT018Journey(
        slot: SeededT018JourneySlot,
      ): Promise<SeededT018Journey> {
        const brief = await prisma.brief.create({
          data: {
            tenantId: provisioned.tenantId,
            clientId: client.id,
            contactId: contact.id,
            title: `${fixture.docPrefix} paid beta ${slot} ${runKey}`,
            rawText: T018_MESSY_BRIEF,
            source: "CHAT",
          },
          select: { id: true },
        });
        const status = slot === "manual" ? "SENT" : "DRAFT";
        const totals = { A: 700_000, B: 1_000_000, C: 1_400_000 } as const;
        const lines = {
          A: [
            {
              name: "One-day interview crew",
              category: "CREW" as const,
              department: "Production",
              rateType: "DAY" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 300_000,
              lineTotalCents: 300_000,
              taxable: false,
            },
            {
              name: "One-day camera package",
              category: "GEAR" as const,
              department: "Camera",
              rateType: "DAY" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 200_000,
              lineTotalCents: 200_000,
              taxable: true,
            },
            {
              name: "Hero edit",
              category: "EDITORIAL" as const,
              department: "Post",
              rateType: "FLAT" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 200_000,
              lineTotalCents: 200_000,
              taxable: false,
            },
          ],
          B: [
            {
              name: "Two-day interview and b-roll crew",
              category: "CREW" as const,
              department: "Production",
              rateType: "DAY" as const,
              quantity: 1,
              days: 2,
              unitRateCents: 250_000,
              lineTotalCents: 500_000,
              taxable: false,
            },
            {
              name: "Two-day camera and lighting package",
              category: "GEAR" as const,
              department: "Camera",
              rateType: "DAY" as const,
              quantity: 1,
              days: 2,
              unitRateCents: 125_000,
              lineTotalCents: 250_000,
              taxable: true,
            },
            {
              name: "Hero edit plus three social cutdowns",
              category: "EDITORIAL" as const,
              department: "Post",
              rateType: "FLAT" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 250_000,
              lineTotalCents: 250_000,
              taxable: false,
            },
          ],
          C: [
            {
              name: "Three-day interview and product crew",
              category: "CREW" as const,
              department: "Production",
              rateType: "DAY" as const,
              quantity: 1,
              days: 3,
              unitRateCents: 200_000,
              lineTotalCents: 600_000,
              taxable: false,
            },
            {
              name: "Three-day cinema, lighting, and product package",
              category: "GEAR" as const,
              department: "Camera",
              rateType: "DAY" as const,
              quantity: 1,
              days: 3,
              unitRateCents: 100_000,
              lineTotalCents: 300_000,
              taxable: true,
            },
            {
              name: "Hero edit and motion graphics",
              category: "GRAPHICS" as const,
              department: "Post",
              rateType: "FLAT" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 300_000,
              lineTotalCents: 300_000,
              taxable: false,
            },
            {
              name: "Six social cutdowns",
              category: "DELIVERABLES" as const,
              department: "Post",
              rateType: "FLAT" as const,
              quantity: 1,
              days: 1,
              unitRateCents: 200_000,
              lineTotalCents: 200_000,
              taxable: false,
            },
          ],
        } as const;
        const optionTokens = {} as Record<"A" | "B" | "C", string>;
        const estimateIds = {} as Record<"A" | "B" | "C", string>;
        for (const label of ["A", "B", "C"] as const) {
          const token = makeToken();
          const seededEstimate = await prisma.estimate.create({
            data: {
              tenantId: provisioned.tenantId,
              briefId: brief.id,
              clientId: client.id,
              contactId: contact.id,
              estimateNumber: `${fixture.docPrefix}-${runKey}-t018-${slot}-${label}`,
              title: `${fixture.estimateTitle} paid beta ${slot} ${label}`,
              status,
              totalCents: totals[label],
              viewToken: token,
              viewTokenExpiresAt: future(),
              lineItems: {
                create: lines[label].map((line, sortOrder) => ({
                  tenantId: provisioned.tenantId,
                  ...line,
                  sortOrder,
                })),
              },
              snapshots: {
                create: {
                  tenantId: provisioned.tenantId,
                  version: 1,
                  reason: "GENERATED",
                  payload: {
                    fixture: "paid-beta-t018",
                    slot,
                    scenario: label,
                    authoritativeSourceText: T018_MESSY_BRIEF,
                  },
                },
              },
            },
            select: { id: true },
          });
          await prisma.bidScenario.create({
            data: {
              tenantId: provisioned.tenantId,
              briefId: brief.id,
              label,
              title:
                label === "A" ? "Lean" : label === "B" ? "Recommended" : "Full",
              description:
                label === "A"
                  ? "One-day interview scope with a hero edit."
                  : label === "B"
                    ? "Two-day interview and b-roll scope with three social cutdowns."
                    : "Three-day interview and product scope with motion graphics and six cutdowns.",
              estimateId: seededEstimate.id,
              totalCents: totals[label],
            },
          });
          optionTokens[label] = token;
          estimateIds[label] = seededEstimate.id;
        }
        return {
          slot,
          briefId: brief.id,
          entryToken: optionTokens.B,
          optionTokens,
          estimateIds,
          expected: { totals: { ...totals }, acceptedLabel: "B" },
        };
      }

      const t018Journeys =
        fixture.tenantSlug === FIXTURES.a.tenantSlug
          ? await Promise.all(
              T018_JOURNEY_SLOTS.map((slot) => createT018Journey(slot)),
            )
          : undefined;

      await mutateOnboardingProgress(
        { action: "acknowledge_market_baseline" },
        { userId: provisioned.userId, role: "OWNER" },
      );

      // The approve handler locks the estimate's chosen path; clear it so a
      // re-seeded run starts from an undecided estimate.
      await prisma.estimate.update({
        where: { id: estimate.id },
        data: { status: "DRAFT", clientRespondedAt: null, responseAcknowledged: false },
      });

      // A terminal-status estimate. The estimate list's filter pills once
      // stopped at ACCEPTED, so a declined row had no filter of its own and
      // rendered as the raw enum; tests/e2e/estimate-status-reachability.spec.ts
      // needs a real DECLINED row to prove a producer can reach it.
      const declinedTitle = `${fixture.estimateTitle} DECLINED`;
      const existingDeclined = await prisma.estimate.findFirst({
        where: { title: declinedTitle },
        select: { id: true },
      });
      const declinedNumber = `${fixture.docPrefix}-2026-901`;
      const declinedEstimate =
        existingDeclined ??
        (await prisma.estimate.create({
          data: {
            tenantId: provisioned.tenantId,
            title: declinedTitle,
            estimateNumber: declinedNumber,
            clientId: client.id,
            contactId: contact.id,
            totalCents: fixture.totalCents,
          },
          select: { id: true },
        }));
      await prisma.estimate.update({
        where: { id: declinedEstimate.id },
        data: { status: "DECLINED" },
      });

      // Detail-route subjects for the status-code spec. One vendor, one
      // document (with the template it cannot exist without), and one cast
      // member per tenant, enough for "your own id renders" and, read from
      // the other tenant's session, "someone else's id is a 404".
      const existingVendor = await prisma.vendor.findFirst({
        where: { name: fixture.vendorName },
        select: { id: true },
      });
      const vendor =
        existingVendor ??
        (await prisma.vendor.create({
          data: {
            tenantId: provisioned.tenantId,
            name: fixture.vendorName,
            category: "Grip & Electric",
          },
          select: { id: true },
        }));

      const templateSlug = `${fixture.tenantSlug}-release`;
      const existingTemplate = await prisma.documentTemplate.findFirst({
        where: { slug: templateSlug },
        select: { id: true },
      });
      const template =
        existingTemplate ??
        (await prisma.documentTemplate.create({
          data: {
            tenantId: provisioned.tenantId,
            name: `${fixture.docPrefix} Location Release`,
            slug: templateSlug,
            category: "LEGAL",
            description: `Seeded release template for ${fixture.tenantName}.`,
            fieldSchema: [],
          },
          select: { id: true },
        }));

      const existingDocument = await prisma.document.findFirst({
        where: { templateId: template.id, projectId: project.id },
        select: { id: true },
      });
      const document =
        existingDocument ??
        (await prisma.document.create({
          data: {
            tenantId: provisioned.tenantId,
            templateId: template.id,
            projectId: project.id,
            recipientName: fixture.personName,
            recipientEmail: `${fixture.tenantSlug}-doc@example.invalid`,
          },
          select: { id: true },
        }));

      const existingCast = await prisma.castMember.findFirst({
        where: { name: fixture.castName },
        select: { id: true },
      });
      const castMember =
        existingCast ??
        (await prisma.castMember.create({
          data: {
            tenantId: provisioned.tenantId,
            name: fixture.castName,
            email: `${fixture.tenantSlug}-cast@example.invalid`,
          },
          select: { id: true },
        }));

      // ── shoot day ──────────────────────────────────────────────────────
      // An in-progress DPR plus, per parallel worker, one unapproved hot cost
      // and one open safety-critical issue with its ApprovalHold. Before #165
      // neither state had a UI caller that could end it; the spec drives the
      // real controls, so these rows must start in the un-actioned state on
      // every seed even when the previous run consumed them.
      const shootDate = new Date("2026-08-18T12:00:00.000Z");
      const existingDpr = await prisma.dailyProductionReport.findFirst({
        where: { projectId: project.id, shootDate },
        select: { id: true },
      });
      const dpr =
        existingDpr ??
        (await prisma.dailyProductionReport.create({
          data: {
            tenantId: provisioned.tenantId,
            projectId: project.id,
            shootDate,
            status: "in_progress",
            startedAt: new Date("2026-08-18T12:02:00.000Z"),
          },
          select: { id: true },
        }));
      // A wrapped report locks every control on the page, so a re-seed has to
      // put the day back in progress or the spec finds disabled buttons.
      await prisma.dailyProductionReport.update({
        where: { id: dpr.id },
        data: { status: "in_progress", wrappedAt: null, wrappedByUserId: null },
      });

      const shootSubjects: SeededShootSubject[] = [];
      for (let i = 0; i < SHOOT_SUBJECT_COUNT; i += 1) {
        const hotCostLabel = `${fixture.hotCostLabel} ${i + 1}`;
        const setIssueTitle = `${fixture.setIssueTitle} ${i + 1}`;

        const existingCost = await prisma.hotCostEntry.findFirst({
          where: { projectId: project.id, label: hotCostLabel },
          select: { id: true },
        });
        const hotCost =
          existingCost ??
          (await prisma.hotCostEntry.create({
            data: {
              tenantId: provisioned.tenantId,
              projectId: project.id,
              dprId: dpr.id,
              category: "overtime",
              department: "Grip",
              label: hotCostLabel,
              // 124_750 cents renders "$1,247.50". The trailing cent is the
              // point: the DPR page used to drop it.
              amountCents: 124_750,
              occurredAt: new Date("2026-08-18T22:00:00.000Z"),
            },
            select: { id: true },
          }));
        await prisma.hotCostEntry.update({
          where: { id: hotCost.id },
          data: { approved: false, approvedAt: null, approvedByUserId: null },
        });

        const existingIssue = await prisma.setIssue.findFirst({
          where: { projectId: project.id, title: setIssueTitle },
          select: { id: true, approvalHoldId: true },
        });
        let holdId = existingIssue?.approvalHoldId ?? null;
        if (holdId === null) {
          const hold = await prisma.approvalHold.create({
            data: {
              tenantId: provisioned.tenantId,
              projectId: project.id,
              reason: setIssueTitle,
            },
            select: { id: true },
          });
          holdId = hold.id;
        }
        const setIssue =
          existingIssue ??
          (await prisma.setIssue.create({
            data: {
              tenantId: provisioned.tenantId,
              projectId: project.id,
              dprId: dpr.id,
              severity: "safety_critical",
              title: setIssueTitle,
              description: "Truss point unrated for the load above first position.",
              approvalHoldId: holdId,
              occurredAt: new Date("2026-08-18T15:00:00.000Z"),
            },
            select: { id: true },
          }));
        // Both halves back to un-actioned: the hold is what the "Safety holds"
        // tile counts and what the resolve control exists to clear.
        await prisma.setIssue.update({
          where: { id: setIssue.id },
          data: { resolvedAt: null, resolvedByUserId: null },
        });
        await prisma.approvalHold.update({
          where: { id: holdId },
          data: { resolvedAt: null },
        });

        shootSubjects.push({
          hotCostId: hotCost.id,
          hotCostLabel,
          setIssueId: setIssue.id,
          setIssueTitle,
          approvalHoldId: holdId,
        });
      }

      // Enough closed pipeline history to exceed the board's closed window.
      //
      // /app/pipeline loads the 25 most recent won/lost/deferred opportunities
      // and reads its counts and dollars from a groupBy over the whole table.
      // A seed with fewer than 25 closed rows exercises neither half: the
      // window never bites and the two numbers are always equal, so a
      // regression that dropped the groupBy and summed the loaded rows would
      // pass. These 30 are what make that difference visible.
      const closedOpportunityCount = await prisma.opportunity.count({
        where: { stage: { in: ["WON", "LOST", "DEFERRED"] } },
      });
      if (closedOpportunityCount < CLOSED_OPPORTUNITY_SEEDS.length) {
        for (const [index, seed] of CLOSED_OPPORTUNITY_SEEDS.entries()) {
          const title = `${fixture.docPrefix} ${seed.title}`;
          const existing = await prisma.opportunity.findFirst({
            where: { title },
            select: { id: true },
          });
          if (existing) continue;
          await prisma.opportunity.create({
            data: {
              tenantId: provisioned.tenantId,
              title,
              company: fixture.contactCompany,
              stage: seed.stage,
              contactId: contact.id,
              valueLowCents: 500_000 + index * 25_000,
              valueHighCents: 900_000 + index * 25_000,
            },
            select: { id: true },
          });
        }
      }

      return {
        clientId: client.id,
        personId: person.id,
        contactId: contact.id,
        projectId: project.id,
        estimateId: estimate.id,
        declinedEstimateId: declinedEstimate.id,
        declinedEstimateNumber: declinedNumber,
        vendorId: vendor.id,
        documentId: document.id,
        castMemberId: castMember.id,
        dprId: dpr.id,
        shootSubjects,
        approvalTokens,
        t018Journeys,
      };
    }
  );

  return {
    tenantId: provisioned.tenantId,
    userId: provisioned.userId,
    tenantSlug: provisioned.tenantSlug,
    tenantName: provisioned.tenantName,
    email: provisioned.email,
    password: password(fixture),
    clientName: fixture.clientName,
    personName: fixture.personName,
    vendorName: fixture.vendorName,
    projectName: fixture.projectName,
    estimateTitle: fixture.estimateTitle,
    estimateNumber: fixture.estimateNumber,
    totalCents: fixture.totalCents,
    ...records,
  };
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function assertRequiredEmptyDatabase(): Promise<void> {
  if (!hasFlag("require-empty")) return;
  const raw =
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    "";
  const databaseName = decodeURIComponent(new URL(raw).pathname.replace(/^\//, ""));
  if (!databaseName.startsWith("production_engine_t018_")) {
    throw new Error(
      `--require-empty only permits a database named production_engine_t018_*; received "${databaseName}".`,
    );
  }
  const [tenantCount, userCount] = await Promise.all([
    prismaUnsafe.tenant.count(),
    prismaUnsafe.authUser.count(),
  ]);
  if (tenantCount !== 0 || userCount !== 0) {
    throw new Error(
      `--require-empty refuses a reused database; found ${tenantCount} tenant(s) and ${userCount} user(s).`,
    );
  }
}

async function main() {
  const host = assertEphemeralDatabase();
  console.log(`Seeding e2e tenants against ${host}`);
  await assertRequiredEmptyDatabase();

  // Public endpoints throttle per IP through the ApiRateLimit table
  // (lib/rate-limit.ts): signing is 10 per 15 minutes. CI gets a fresh
  // database so it never notices, but a developer re-running the suite locally
  // hits the wall on the third pass and the failure surfaces as a missing
  // element, not as a 429. Clear the counters as part of seeding.
  await prismaUnsafe.apiRateLimit.deleteMany({});

  const a = await seedTenant(FIXTURES.a);
  const b = await seedTenant(FIXTURES.b);

  // Cross-check the seed itself: two different tenants, and B's marker is
  // genuinely absent from A's data. A seed that collided would make the
  // isolation spec pass for the wrong reason.
  if (a.tenantId === b.tenantId) {
    throw new Error("Seed produced one tenant, not two; the isolation spec would be vacuous.");
  }
  if (JSON.stringify(a).includes(b.tenantName)) {
    throw new Error("Tenant A's fixture contains tenant B's marker; markers must be disjoint.");
  }

  const out = resolve(arg("out") ?? "test-results/e2e-seed.json");
  mkdirSync(dirname(out), { recursive: true });
  const payload: SeedFixtureFile = { seededAt: new Date().toISOString(), a, b };
  writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`);

  console.log(`Tenant A : ${a.tenantName} (${a.tenantId})`);
  console.log(`Tenant B : ${b.tenantName} (${b.tenantId})`);
  console.log(`Fixture  : ${out}`);
}

main()
  .then(() => prismaUnsafe.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await prismaUnsafe.$disconnect();
    process.exit(1);
  });
