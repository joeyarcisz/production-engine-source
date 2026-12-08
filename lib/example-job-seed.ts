/**
 * Write every example job's full record set into ONE tenant.
 *
 * Called from lib/example-project-seed.ts after the Northstar walkthrough and
 * the Calendar holds exist, inside the same tenant scope, so the projects and
 * clients the specs point at are already there. See lib/example-jobs/types.ts
 * for what a spec is and the rules it keeps.
 *
 * Each job is written model by model in EXAMPLE_JOB_MODEL_ORDER. Rows of one
 * model go concurrently, and the three jobs run side by side, because this
 * runs inside the signup request: a thousand sequential round trips would be
 * seconds added to a new workspace's first page.
 */
import type { Prisma } from "@prisma/client";
import { computeActualizationSummary } from "./actualization-summary";
import { computeBillingReadiness } from "./billing-readiness";
import { generateAccessCode } from "./client-auth";
import { generateViewToken } from "./estimate-portal";
import { getInternalBoardId } from "./internal-board";
import { ensureDefaultDocumentTemplates } from "./document-templates";
import { exampleCalendarWeekStart, exampleHoldDate } from "./example-calendar-seed";
import { harborPineJob } from "./example-jobs/harbor-pine";
import { mesquiteMainJob } from "./example-jobs/mesquite-main";
import { northstarJobExtras } from "./example-jobs/northstar";
import { ridgelineJob } from "./example-jobs/ridgeline";
import { workspaceExamples } from "./example-jobs/workspace";
import {
  DEFAULT_TEMPLATE_SLUGS,
  EXAMPLE_JOB_MODEL_ORDER,
  type DefaultTemplateSlug,
  type ExampleJobContext,
  type ExampleJobModel,
  type ExampleJobRow,
  type ExampleJobRows,
  type ExampleJobSpec,
} from "./example-jobs/types";
import { EXAMPLE_ID_PREFIX, EXAMPLE_PROJECT_KEY } from "./example-project";
import { prisma } from "./prisma";
import { generateShareToken } from "./share-tokens";
import { buildWrapPacketContent, compileWrapPacket } from "./wrap-packet";

/** Every job spec, in the order the onboarding hub lists the projects. */
export const EXAMPLE_JOB_SPECS: ReadonlyArray<{ projectKey: string; spec: ExampleJobSpec }> = [
  { projectKey: EXAMPLE_PROJECT_KEY, spec: northstarJobExtras },
  { projectKey: "project-harbor-pine", spec: harborPineJob },
  { projectKey: "project-ridgeline", spec: ridgelineJob },
  { projectKey: "project-mesquite-main", spec: mesquiteMainJob },
];

type Upserter = { upsert: (args: unknown) => Promise<unknown> };

/**
 * Columns a reseed leaves alone. A spec's `create` is re-asserted on every
 * reseed by default, which is right for copy and structure, but a portal
 * access code or public link token is drawn fresh each time a spec is
 * evaluated, and rewriting it would break the code the producer already
 * opened the portal with, or a link they already sent.
 */
const NEVER_REWRITTEN: Partial<Record<ExampleJobModel, readonly string[]>> = {
  clientAccessCode: ["code"],
  estimate: ["viewToken", "shareToken"],
  brief: ["shareToken"],
};

function defaultUpdate(model: ExampleJobModel, fields: Record<string, unknown>): Record<string, unknown> {
  const kept = NEVER_REWRITTEN[model];
  if (!kept) return fields;
  return Object.fromEntries(Object.entries(fields).filter(([key]) => !kept.includes(key)));
}

/**
 * The example alerts a window does not already have another row for.
 *
 * Editing an example window's end date rebuilds its untouched alerts with
 * fresh ids (PATCH /api/traffic/rights-windows/[id]), and ExpirationEvent has
 * no unique key on window and lookahead, so upserting the example ids again
 * would give that window two alerts for the same day. The PATCH skips a
 * lookahead a surviving row already covers, and a reseed keeps the same rule.
 */
async function uncoveredLookaheads(
  tenantId: string,
  rows: Array<ExampleJobRow<"expirationEvent">>,
): Promise<Array<ExampleJobRow<"expirationEvent">>> {
  if (rows.length === 0) return rows;
  const others = await prisma.expirationEvent.findMany({
    where: {
      tenantId,
      rightsWindowId: { in: [...new Set(rows.map((row) => row.create.rightsWindowId))] },
      id: { notIn: rows.map((row) => row.create.id) },
    },
    select: { rightsWindowId: true, daysBefore: true },
  });
  const covered = new Set(others.map((event) => `${event.rightsWindowId}:${event.daysBefore}`));
  return rows.filter((row) => !covered.has(`${row.create.rightsWindowId}:${row.create.daysBefore}`));
}

async function writeJobRows(tenantId: string, rows: ExampleJobRows): Promise<void> {
  // The model name is a literal from EXAMPLE_JOB_MODEL_ORDER, but Prisma's
  // client type cannot narrow an indexed delegate, so the shape is asserted
  // once here, the way lib/example-project-removal.ts does for its deletes.
  const delegates = prisma as unknown as Record<ExampleJobModel, Upserter>;
  for (const model of EXAMPLE_JOB_MODEL_ORDER) {
    const list = (
      model === "expirationEvent" ? await uncoveredLookaheads(tenantId, rows.expirationEvent ?? []) : rows[model]
    ) as Array<ExampleJobRow<ExampleJobModel>> | undefined;
    if (!list?.length) continue;
    await Promise.all(
      list.map((row) => {
        const { id, ...fields } = row.create;
        return delegates[model].upsert({
          where: { id },
          create: { ...row.create, tenantId },
          update: row.update ?? defaultUpdate(model, fields),
        });
      }),
    );
  }
}

/** The context every spec is evaluated against, for this tenant and week. */
export async function exampleJobContext(
  exampleId: (key: string) => string,
  userId: string,
  now: Date,
): Promise<ExampleJobContext> {
  const weekStart = exampleCalendarWeekStart(now);
  const projects = await prisma.project.findMany({
    where: {
      id: {
        in: [
          exampleId(EXAMPLE_PROJECT_KEY),
          exampleId("project-harbor-pine"),
          exampleId("project-ridgeline"),
          exampleId("project-mesquite-main"),
        ],
      },
    },
    select: { id: true, clientId: true, createdAt: true },
  });
  await ensureDefaultDocumentTemplates();
  const templates = await prisma.documentTemplate.findMany({
    where: { slug: { in: [...DEFAULT_TEMPLATE_SLUGS] } },
    select: { id: true, slug: true },
  });
  const templateIds = Object.fromEntries(
    DEFAULT_TEMPLATE_SLUGS.map((slug) => {
      const template = templates.find((row) => row.slug === slug);
      if (!template) throw new Error(`Default document template ${slug} is missing.`);
      return [slug, template.id];
    }),
  ) as Record<DefaultTemplateSlug, string>;
  const projectOf = (key: string) => {
    const project = projects.find((row) => row.id === exampleId(key));
    if (!project?.clientId) throw new Error(`Example project ${key} has no client; seed the walkthrough first.`);
    return { clientId: project.clientId, createdAt: project.createdAt };
  };
  return {
    id: exampleId,
    userId,
    now,
    weekStart,
    day: (offset) => exampleHoldDate(weekStart, offset),
    at: (offset, hhmm) => {
      const [hours, minutes] = hhmm.split(":").map(Number);
      const date = new Date(weekStart);
      date.setUTCDate(date.getUTCDate() + offset);
      date.setUTCHours(hours, minutes, 0, 0);
      return date;
    },
    templateIds,
    clientIds: {
      northstar: projectOf(EXAMPLE_PROJECT_KEY).clientId,
      harborPine: projectOf("project-harbor-pine").clientId,
      ridgeline: projectOf("project-ridgeline").clientId,
      mesquiteMain: projectOf("project-mesquite-main").clientId,
    },
    projectCreatedAt: {
      northstar: projectOf(EXAMPLE_PROJECT_KEY).createdAt,
      harborPine: projectOf("project-harbor-pine").createdAt,
      ridgeline: projectOf("project-ridgeline").createdAt,
      mesquiteMain: projectOf("project-mesquite-main").createdAt,
    },
    accessCode: generateAccessCode,
    viewToken: generateViewToken,
    shareToken: generateShareToken,
    internalBoardId: await getInternalBoardId(),
  };
}

/**
 * Write all four example jobs. Assumes the caller is inside
 * `withTenant({ tenantId, writable: true })` and has already written the
 * Northstar walkthrough and the Calendar holds.
 */
export async function seedExampleJobs(
  tenantId: string,
  exampleId: (key: string) => string,
  userId: string,
  now: Date,
): Promise<void> {
  const ctx = await exampleJobContext(exampleId, userId, now);
  // The workspace's own examples first: a job's vendor, equipment or brief
  // may point at a category, a piece of owned gear or a deal written here.
  await writeJobRows(tenantId, workspaceExamples(ctx));
  await Promise.all(EXAMPLE_JOB_SPECS.map(({ spec }) => writeJobRows(tenantId, spec(ctx))));
  await Promise.all(
    EXAMPLE_JOB_SPECS.map(({ projectKey }) => writeDerivedRows(tenantId, exampleId, projectKey, userId, now)),
  );
}

/**
 * Write {@link EXAMPLE_JOB_DERIVED_MODELS} for one job, with the same
 * functions the Wrap screen's Re-check button uses, after every job row is in,
 * so the verdict always agrees with the example it sits in.
 */
async function writeDerivedRows(
  tenantId: string,
  exampleId: (key: string) => string,
  projectKey: string,
  userId: string,
  now: Date,
): Promise<void> {
  const projectId = exampleId(projectKey);
  // findFirst, not findUnique, so the tenant extension scopes the read.
  const project = await prisma.project.findFirst({
    where: { id: projectId },
    select: { name: true, closedAt: true, deletedAt: true },
  });
  if (!project) throw new Error(`example project ${projectKey} is missing`);
  // A job closed through Wrap's Close project can no longer be re-checked or
  // recompiled by anyone, so its snapshots are written as they stood the
  // moment it closed, never with a date after the close.
  const closedAt = project.deletedAt ? project.closedAt : null;
  const at = closedAt ?? now;
  // Billing readiness reads the actualization summary (its gate 7), so the
  // summary is written first.
  const summary = await computeActualizationSummary(projectId);
  await prisma.actualizationSummary.upsert({
    where: { tenantId_projectId: { tenantId, projectId } },
    create: { id: exampleId(`${projectKey}-actualization-summary`), tenantId, projectId, ...summary, computedAt: at },
    update: { ...summary, computedAt: at },
  });
  const readiness = await computeBillingReadiness(projectId);
  const checksJson = readiness.checks as unknown as Prisma.InputJsonValue;
  await prisma.billingReadinessSnapshot.upsert({
    where: { id: exampleId(`${projectKey}-billing-readiness`) },
    create: {
      id: exampleId(`${projectKey}-billing-readiness`),
      tenantId,
      projectId,
      ready: readiness.ready,
      checksJson,
      runByUserId: userId,
      runAt: at,
    },
    update: { ready: readiness.ready, checksJson, runByUserId: userId, runAt: at },
  });
  // A job's wrap packet is written by its spec, but its content is a
  // snapshot of the job's other records. Compiling it here, with the same
  // function as the Wrap screen's Compile button, keeps each of its ten
  // sections in step with the rows above instead of a hand-written copy. A
  // closed job's packet was compiled on its way out, while it was still in
  // wrap; compileWrapPacket refuses a closed job, so it is built from the
  // same sections without that check.
  const content = closedAt
    ? { ...(await buildWrapPacketContent({ id: projectId, name: project.name, phase: "wrap" })), compiledAt: closedAt }
    : await compileWrapPacket(projectId);
  const contentJson = content as unknown as Prisma.InputJsonValue;
  await prisma.wrapPacket.updateMany({
    where: { projectId, id: { startsWith: EXAMPLE_ID_PREFIX } },
    data: { contentJson, compiledAt: at, compiledByUserId: userId },
  });
}
