/**
 * "Price a job from a brief" for the MCP connector.
 *
 * start_estimate does what the app's New Intake screen does, in the same
 * order, but drives it from a plain-language brief instead of a form:
 *   1. create the Brief exactly like POST /api/scope-engine/briefs,
 *   2. return at once with the brief workspace link,
 *   3. in the background, parse the brief (parseBriefIntake, the app's parse
 *      step) and run runEstimateDraft, the same run the app's
 *      estimate-draft/start route hands to runAfter.
 * Brief.status is flipped to analyzing BEFORE returning, so the workspace
 * cannot race a second run, and a failed run resets the brief to draft.
 *
 * The route runs every call read-only. The write happens inside a fresh
 * withTenant with writable true, and only after the tenant's plan passes the
 * app's own isWritable test. The model calls go through lib/ai/provider.ts,
 * which calls assertAiSpendAllowed at the call boundary, so trial caps apply.
 */

import { assertAiSpendAllowed, AiSpendLimitError } from "@/lib/ai/spend-guard";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { CATEGORY_LABELS } from "@/lib/catalog-constants";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import { isWritable } from "@/lib/billing/enforcement";
import { ensureUnassignedClient } from "@/lib/crm";
import { scoreBriefIntake } from "@/lib/intake-completeness";
import { parseBriefIntake } from "@/lib/parse-brief";
import { briefTextTitle, MAX_BRIEF_TITLE_LENGTH } from "@/lib/project-engine/intake-autofill";
import { isScopeRunResumable } from "@/lib/project-engine/lifecycle";
import { resetBriefAfterFailedEstimateDraft, runEstimateDraft } from "@/lib/project-engine/estimate-draft-run";
import { runAfter } from "@/lib/run-after";
import { logError } from "@/lib/logger";
import { getBillingAppUrl } from "@/lib/billing/stripe";
import type { ApiTokenPrincipal } from "@/lib/api-tokens";
import type { SessionUser } from "@/lib/admin-auth";
import { McpParamsError, McpToolError, type McpToolDefinition } from "@/lib/mcp/protocol";
import { RATE_LIMITS, rateLimitGuardForKey } from "@/lib/rate-limit";

const ROUTE = "mcp start_estimate";
const BRIEF_MIN = 20;
const BRIEF_MAX = 8000;
const TOP_GROUPS = 8;

/** Pricing runs a workspace may have going at once from an assistant. */
const MAX_IN_FLIGHT = 2;
/** A run older than this is stalled, not in flight, and does not block a new one. */
const IN_FLIGHT_WINDOW_MS = 30 * 60 * 1000;

const BUSY =
  "Production Engine is already pricing two briefs for this workspace. Wait for one to finish, then start the next.";
const TOO_MANY =
  "This workspace has started the most estimates allowed from an assistant in an hour. Try again later, or start one in Production Engine.";

const PLAN_INACTIVE =
  "This workspace's plan is not active, so Production Engine cannot start an estimate. Choose a plan in Settings under Plan & Billing, then try again.";

function money(cents: number) {
  return { amount: cents, currency: "USD", display: formatCents(cents) };
}

function text(args: Record<string, unknown>, key: string, opts: { required?: boolean; min?: number; max: number }) {
  const value = args[key];
  if (value == null || value === "") {
    if (opts.required) throw new McpParamsError(`${key} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw new McpParamsError(`${key} must be a string.`);
  const trimmed = value.trim();
  if (opts.required && !trimmed) throw new McpParamsError(`${key} is required.`);
  if (opts.min && trimmed.length < opts.min) {
    throw new McpParamsError(`${key} must be at least ${opts.min} characters.`);
  }
  if (trimmed.length > opts.max) throw new McpParamsError(`${key} must be at most ${opts.max} characters.`);
  return trimmed || undefined;
}

function briefUrl(id: string): string {
  return `${getBillingAppUrl()}/app/project-engine/briefs/${id}`;
}

/** Same shaping as requireAdminUser: OWNER/ADMIN read as "admin", everyone else "producer". */
function donorRole(role: string): string {
  if (role === "FIELD_PRODUCER") return "field_producer";
  return role === "OWNER" || role === "ADMIN" ? "admin" : "producer";
}

async function sessionUserFor(principal: ApiTokenPrincipal): Promise<SessionUser> {
  // AuthUser is PLATFORM (readable outside scope), the same lookup requireAdminUser makes.
  const authUser = await prisma.authUser.findUnique({
    where: { id: principal.userId },
    select: { name: true },
  });
  return {
    id: principal.userId,
    email: principal.email,
    name: authUser?.name ?? principal.email.split("@")[0],
    role: donorRole(principal.role),
    permissions: [],
    dashboardVariant: null,
    producerOsEnabled: true,
    tenantId: principal.tenantId,
    accessibleProjectIds: null,
  };
}

export function buildEstimatorTools(principal: ApiTokenPrincipal): McpToolDefinition[] {
  return [
    {
      name: "start_estimate",
      title: "Start an estimate from a brief",
      description:
        "Creates a draft brief in Production Engine from a plain-language job description and starts pricing it. " +
        "This creates a draft brief and estimate in the workspace and uses the workspace's AI allowance. " +
        "It returns a briefId right away; pricing takes a few minutes.",
      inputSchema: {
        type: "object",
        properties: {
          brief: {
            type: "string",
            minLength: BRIEF_MIN,
            maxLength: BRIEF_MAX,
            description: "The job in plain words: what is being made, deliverables, shoot days, locations, crew, timing, budget hints.",
          },
          title: { type: "string", maxLength: MAX_BRIEF_TITLE_LENGTH, description: "Optional name for the brief. Defaults to the first line of the description." },
          clientName: { type: "string", maxLength: 200, description: "Optional client or agency name." },
        },
        required: ["brief"],
        additionalProperties: false,
      },
      writes: true,
      run: async (args) => {
        const rawText = text(args, "brief", { required: true, min: BRIEF_MIN, max: BRIEF_MAX })!;
        const title = (text(args, "title", { max: MAX_BRIEF_TITLE_LENGTH }) ?? (briefTextTitle(rawText) || "Untitled intake")).slice(
          0,
          MAX_BRIEF_TITLE_LENGTH,
        );
        const clientName = text(args, "clientName", { max: 200 });

        // The plan gate: the app's own isWritable, read from the tenant row.
        const tenant = await prisma.tenant.findUnique({ where: { id: principal.tenantId }, select: { status: true } });
        if (!tenant || !isWritable(tenant.status)) throw new McpToolError(PLAN_INACTIVE);

        // One chat (or a leaked token) must not start a pile of AI pricing runs.
        // Running briefs count first, so a refusal here spends no hourly quota.
        const running = await prisma.brief.count({
          where: { status: "analyzing", createdAt: { gte: new Date(Date.now() - IN_FLIGHT_WINDOW_MS) } },
        });
        if (running >= MAX_IN_FLIGHT) throw new McpToolError(BUSY);
        const quota = await rateLimitGuardForKey(`mcp_estimate:${principal.tenantId}`, RATE_LIMITS.mcpEstimate);
        if (quota.blocked) throw new McpToolError(TOO_MANY);

        const ctx = { ...requireTenant(), writable: true };
        const user = await sessionUserFor(principal);

        // Check the AI allowance before writing anything, so a capped trial
        // hears why now instead of getting a failed draft brief later.
        try {
          await withTenant(ctx, () => assertAiSpendAllowed());
        } catch (error) {
          if (error instanceof AiSpendLimitError) throw new McpToolError(error.message);
          throw error;
        }

        const brief = await withTenant(ctx, async () => {
          const { id: clientId } = await ensureUnassignedClient();
          const config = await prisma.tenantConfig.findFirst({ select: { homeMarket: true } });
          const market = config?.homeMarket?.trim() || null;
          let created = await prisma.brief.create({
            data: {
              tenantId: principal.tenantId,
              clientId,
              title,
              rawText,
              market,
              createdById: principal.userId,
              status: "analyzing",
              clientName: clientName ?? null,
              budgetKnown: false,
            },
          });
          const score = scoreBriefIntake(created).score;
          if (score !== created.intakeCompletenessScore) {
            created = (await prisma.brief.update({ where: { id: created.id }, data: { intakeCompletenessScore: score } })) ?? created;
          }
          return created;
        });

        const newId = brief.id;
        runAfter(() =>
          withTenant(ctx, async () => {
            try {
              // The app parses the brief, then starts the estimate draft.
              await parseBriefIntake(newId);
              await runEstimateDraft({ briefId: newId, user });
            } catch (error) {
              logError({ route: `${ROUTE} (background)`, tenantId: principal.tenantId }, error);
              await resetBriefAfterFailedEstimateDraft(newId, ROUTE);
            }
          }),
        );

        return {
          briefId: brief.id,
          status: "analyzing",
          url: briefUrl(newId),
          message:
            "The brief is saved and pricing has started. It takes a few minutes. Check with get_estimate using this briefId.",
        };
      },
    },
    {
      name: "get_estimate",
      title: "Get the estimate for a brief",
      description:
        "Reports where a started estimate stands (analyzing, ready or failed) and, when ready, " +
        "the pricing scenarios with totals and the largest line groups. Read-only.",
      inputSchema: {
        type: "object",
        properties: { briefId: { type: "string", description: "The briefId returned when the estimate was started." } },
        required: ["briefId"],
        additionalProperties: false,
      },
      run: async (args) => {
        const wanted = text(args, "briefId", { required: true, max: 100 })!;
        const brief = await prisma.brief.findFirst({
          where: { id: wanted, tenantId: principal.tenantId },
          select: {
            id: true,
            title: true,
            status: true,
            updatedAt: true,
            _count: { select: { scopeSnapshots: true } },
            bidScenarios: {
              orderBy: { label: "asc" },
              select: {
                label: true,
                title: true,
                description: true,
                totalCents: true,
                estimate: {
                  select: {
                    estimateNumber: true,
                    totalCents: true,
                    lineItems: { select: { category: true, lineTotalCents: true } },
                  },
                },
              },
            },
          },
        });
        if (!brief) throw new McpToolError(`No brief with id ${wanted} in this workspace.`);
        const url = briefUrl(brief.id);
        const priced = brief.bidScenarios.filter((scenario) => scenario.estimate);

        if (brief.status === "analyzing") {
          const stalled = isScopeRunResumable({
            status: brief.status,
            hasScopeSnapshot: brief._count.scopeSnapshots > 0,
            updatedAt: brief.updatedAt,
          });
          if (stalled) {
            return {
              briefId: brief.id,
              title: brief.title,
              status: "failed",
              message:
                "The pricing run did not finish and has timed out. Open the brief workspace to restart it.",
              url,
            };
          }
          return {
            briefId: brief.id,
            title: brief.title,
            status: "analyzing",
            message: "Still pricing. Check again in a minute or two.",
            url,
          };
        }

        if (priced.length === 0) {
          return {
            briefId: brief.id,
            title: brief.title,
            status: "failed",
            message:
              "No estimate was produced. The run stopped before pricing finished, which the app records by returning the brief to draft. Open the brief workspace to try again.",
            url,
          };
        }

        return {
          briefId: brief.id,
          title: brief.title,
          status: "ready",
          message: "The estimate is ready. These are draft numbers for the producer to review in the app.",
          scenarios: priced.map((scenario) => {
            const estimate = scenario.estimate!;
            const byCategory = new Map<string, number>();
            for (const line of estimate.lineItems) {
              byCategory.set(line.category, (byCategory.get(line.category) ?? 0) + line.lineTotalCents);
            }
            const topLineGroups = [...byCategory.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, TOP_GROUPS)
              .map(([group, cents]) => ({
                group: CATEGORY_LABELS[group as keyof typeof CATEGORY_LABELS] ?? group,
                total: money(cents),
              }));
            return {
              label: scenario.label,
              title: scenario.title,
              description: scenario.description,
              estimateNumber: estimate.estimateNumber,
              total: money(estimate.totalCents),
              lineCount: estimate.lineItems.length,
              topLineGroups,
            };
          }),
          url,
        };
      },
    },
  ];
}
