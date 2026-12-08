/**
 * Read-only production tools for the MCP server: what is happening today,
 * how a job is doing, one shoot day, and where crew paperwork stands.
 *
 * Same conventions as lib/mcp/tools.ts: the route wraps every call in the
 * token's tenant scope (writable false), so the scoped `prisma` client filters
 * by tenant; deleted projects are never returned; money is integer cents plus a
 * `display` string; lists are capped and say when they were cut.
 */
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { isoDayInZone } from "@/lib/dates";
import { getProjectShootDays } from "@/lib/call-sheet-days";
import { getShootDay } from "@/lib/shoot-day";
import { listOwedToCrew } from "@/lib/crew-owed";
import { getCrewStartPacketStatus } from "@/lib/crew-start-packet";
import { loadStartworkRoster, STARTWORK_STEPS } from "@/lib/pre-pro/startwork-roster";
import { loadProjectCommandState } from "@/lib/production-intelligence/load-project-command-state";
import { evaluateProjectBlockers } from "@/lib/production-intelligence/blockers/evaluate-project-blockers";
import { evaluateProjectReadiness } from "@/lib/production-intelligence/readiness/evaluate-project-readiness";
import { evaluateProjectRisks } from "@/lib/production-intelligence/risks/evaluate-project-risks";
import { loadDueThisWeek } from "@/lib/production-intelligence/due-this-week";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { requireTenant, runWithTenant } from "@/lib/tenant-context";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import type { ApiTokenPrincipal } from "@/lib/api-tokens";
import { McpParamsError, McpToolError, type McpToolDefinition } from "@/lib/mcp/protocol";
import { DELIVERABLE_STATUS_LABELS } from "@/lib/mcp/business-tools";

const LIST_CAP = 25;
const projectIdProp = { type: "string", description: "A Production Engine project id." };

function money(cents: number) {
  return { amount: cents, currency: "USD", display: formatCents(cents) };
}

function text(args: Record<string, unknown>, key: string, required = false) {
  const value = args[key];
  if (value == null || value === "") {
    if (required) throw new McpParamsError(`${key} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw new McpParamsError(`${key} must be a string.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new McpParamsError(`${key} is required.`);
  if (trimmed.length > 200) throw new McpParamsError(`${key} is too long.`);
  return trimmed || undefined;
}

async function requireProject(projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!project) throw new McpToolError(`No project with id ${projectId} in this workspace.`);
  return project;
}

const CALL_SHEET_LABELS = new Map<string, string>(CALL_SHEET_STATUSES.map((s) => [s.value, s.label]));
const callSheetLabel = (status: string | null) => (status ? (CALL_SHEET_LABELS.get(status) ?? status) : "No call sheet yet");

/** Runs `fn` in the workspace's wall-clock zone so shoot-day keys are never UTC. */
async function inWorkspaceZone<T>(fn: (timeZone: string) => Promise<T>): Promise<T> {
  const timeZone = await getTenantTimeZone();
  return runWithTenant({ ...requireTenant(), timezone: timeZone }, () => fn(timeZone));
}

const PHASE_WORDS: Record<string, string> = {
  brief: "the brief",
  scope_bid: "bid and scope",
  awarded: "the award",
  pre_pro: "pre-production",
  shoot: "the shoot",
  post: "post",
  wrap: "wrap",
  closed: "closing out",
};

/** Turns internal enum and phase keys in engine text into words a producer would say. */
export function plainText(value: string): string {
  return value
    .replace(/\bmay affect ([a-z]+(?:_[a-z]+)*)\b/g, (_m, key: string) => `may affect ${PHASE_WORDS[key] ?? key.replace(/_/g, " ")}`)
    .replace(/\b[A-Z]{2,}(?:_[A-Z]+)+\b|\b[A-Z]{4,}\b/g, (token) => {
      const label = DELIVERABLE_STATUS_LABELS[token];
      return label ? label.toLowerCase() : /_/.test(token) ? token.toLowerCase().replace(/_/g, " ") : token;
    });
}

function omitInstant<T extends { expiresAt: string }>(row: T): Omit<T, "expiresAt"> {
  const copy: Partial<T> = { ...row };
  delete copy.expiresAt;
  return copy as Omit<T, "expiresAt">;
}

const uniqueText = (values: string[]) => [...new Set(values.map(plainText))];

function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const capped = <T,>(rows: T[]) => ({ data: rows.slice(0, LIST_CAP), truncated: rows.length > LIST_CAP });

export function buildProductionTools(_principal: ApiTokenPrincipal): McpToolDefinition[] {
  return [
    {
      name: "daily_brief",
      title: "Daily brief",
      description:
        "What is happening today and the next few days across all open projects: shoot days, deliverables and tasks due or overdue, and holds and permits about to expire, in the workspace's time zone.",
      inputSchema: {
        type: "object",
        properties: {
          days: { type: "integer", minimum: 1, maximum: 14, description: "How many days ahead, today included (default 7)." },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const value = args.days ?? 7;
        if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 14) {
          throw new McpParamsError("days must be a whole number from 1 to 14.");
        }
        const brief = await loadDueThisWeek({ days: value });
        // The instant is a UTC ISO string; producers read the calendar date in the workspace zone (expiresOn).
        return {
          ...brief,
          holds: brief.holds.map((hold) => omitInstant(hold)),
          permits: brief.permits.map((permit) => omitInstant(permit)),
        };
      },
    },
    {
      name: "job_health",
      title: "Job health",
      description:
        "How one project is doing: overall status, the top risks, what is blocking it, and readiness gaps by area, in plain language.",
      inputSchema: {
        type: "object",
        properties: { projectId: projectIdProp },
        required: ["projectId"],
        additionalProperties: false,
      },
      run: async (args) => {
        const project = await requireProject(text(args, "projectId", true)!);
        const state = await loadProjectCommandState(project.id);
        const blockers = evaluateProjectBlockers(state);
        const risks = evaluateProjectRisks(state, blockers);
        const readiness = evaluateProjectReadiness(state);
        const critical = blockers.some((b) => b.severity === "critical") || readiness.riskLevel === "Critical";
        const status = critical
          ? "Blocked or critical"
          : readiness.riskLevel === "High"
            ? "At risk"
            : readiness.riskLevel === "Medium"
              ? "Needs attention"
              : readiness.riskLevel === "Low"
                ? "On track"
                : "Not enough information";
        const openBlockers = blockers.filter((b) => b.status === "open");
        const openRisks = risks;
        const gaps = readiness.categories.filter((c) => c.status !== "ready");
        return {
          project,
          status,
          riskLevel: readiness.riskLevel,
          readinessScore: readiness.overallScore,
          blockers: capped(
            uniqueBy(openBlockers, (b) => `${b.title}|${b.reason}`).map((b) => ({
              title: plainText(b.title),
              severity: b.severity,
              why: plainText(b.reason),
              dueDate: b.dueDate ?? null,
            })),
          ),
          risks: capped(
            uniqueBy(openRisks, (r) => `${r.title}|${r.reason}`).map((r) => ({
              title: plainText(r.title),
              area: r.category,
              severity: r.severity,
              why: plainText(r.reason),
              suggestedAction: plainText(r.recommendedAction),
            })),
          ),
          readinessGaps: capped(
            gaps.map((c) => ({
              area: c.label,
              score: c.score,
              status: c.status,
              missing: uniqueText(c.missingRequirements).slice(0, 5),
              blockedBy: uniqueText(c.blockingItems).slice(0, 5),
            })),
          ),
        };
      },
    },
    {
      name: "shoot_day",
      title: "Shoot day",
      description:
        "One shoot day of a project: call and wrap times, location, crew with call times, equipment and call sheet status. Give a date (YYYY-MM-DD) or a schedule day id, or get the next upcoming day.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: projectIdProp,
          date: { type: "string", description: "Shoot date, YYYY-MM-DD, in the workspace's time zone." },
          scheduleDayId: { type: "string", description: "A Production Engine schedule day id." },
        },
        required: ["projectId"],
        additionalProperties: false,
      },
      run: async (args) => {
        const project = await requireProject(text(args, "projectId", true)!);
        const date = text(args, "date");
        const scheduleDayId = text(args, "scheduleDayId");
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new McpParamsError("date must be YYYY-MM-DD.");
        return inWorkspaceZone(async (timeZone) => {
          const days = await getProjectShootDays(project.id);
          const today = isoDayInZone(new Date(), timeZone);
          const day = scheduleDayId
            ? days.find((d) => d.scheduleDayId === scheduleDayId)
            : date
              ? days.find((d) => d.dateKey === date)
              : days.find((d) => d.dateKey >= today);
          if (!day) {
            throw new McpToolError(
              scheduleDayId || date
                ? "That project has no shoot day matching that date or id."
                : "That project has no upcoming shoot day.",
            );
          }
          const full = day.scheduleDayId ? await getShootDay(day.scheduleDayId) : null;
          let crew = (full?.crew ?? []).map((c) => ({ name: c.name, role: c.role, callTime: c.callTime }));
          if (crew.length === 0 && day.callSheetId) {
            const calls = await prisma.crewCall.findMany({
              where: { callSheetId: day.callSheetId },
              select: { name: true, role: true, callTime: true },
              orderBy: { name: "asc" },
              take: 200,
            });
            crew = calls;
          }
          const equipment = (full?.equipment ?? []).map((e) => ({ item: e.itemName, category: e.category, quantity: e.quantity }));
          const sheet = full?.callSheet;
          return {
            project,
            date: day.dateKey,
            dayNumber: day.dayNumber,
            of: days.length,
            scheduleDayId: day.scheduleDayId,
            label: full?.label ?? null,
            callTime: day.callTime,
            wrapTime: day.wrapTime,
            location: { name: day.locationName, address: day.locationAddress },
            notes: full?.notes ?? null,
            callSheet: {
              status: callSheetLabel(day.callSheetStatus),
              lunchTime: sheet?.lunchTime ?? null,
              sunrise: sheet?.sunrise ?? null,
              sunset: sheet?.sunset ?? null,
              weather: sheet?.weatherSummary ?? null,
              nearestHospital: sheet?.hospitalName ?? null,
            },
            crew: capped(crew),
            equipment: capped(equipment),
          };
        });
      },
    },
    {
      name: "crew_status",
      title: "Crew status",
      description:
        "Who is booked on a project, whose start paperwork (W-9, direct deposit, I-9, deal memo) is unfinished, and what the company still owes crew for money they fronted.",
      inputSchema: {
        type: "object",
        properties: { projectId: projectIdProp },
        required: ["projectId"],
        additionalProperties: false,
      },
      run: async (args) => {
        const project = await requireProject(text(args, "projectId", true)!);
        const [roster, owed, lines] = await Promise.all([
          loadStartworkRoster(project.id),
          listOwedToCrew(project.id),
          prisma.projectCrew.findMany({
            where: { projectId: project.id },
            select: { id: true, name: true, role: true, bookingStatus: true },
            orderBy: { name: "asc" },
            take: 100,
          }),
        ]);
        const packets = await Promise.all(lines.map((l) => getCrewStartPacketStatus(l.id)));
        const DEAL_MEMO = { signed: "Signed", to_sign: "Sent, waiting on signature", not_ready: "Not sent" } as const;
        const W9 = { on_file: "On file", requested: "Requested", not_requested: "Not requested" } as const;
        const totalOwed = owed.reduce((sum, p) => sum + p.totalCents, 0);
        return {
          project,
          booked: capped(
            roster.map((r) => {
              const missing = STARTWORK_STEPS.filter((s) => !r[s.key]).map((s) => s.label);
              return { name: r.name, paperworkComplete: missing.length === 0, missing };
            }),
          ),
          crewLines: capped(
            lines.map((l, i) => ({
              name: l.name,
              role: l.role,
              booking: l.bookingStatus ?? null,
              dealMemo: DEAL_MEMO[packets[i].dealMemo],
              w9: W9[packets[i].w9],
              contactDetails: packets[i].contact === "done" ? "Submitted" : "Missing",
            })),
          ),
          owedToCrew: {
            total: money(totalOwed),
            people: capped(
              owed.map((p) => ({
                name: p.name,
                total: money(p.totalCents),
                receipts: p.receipts.slice(0, 10).map((r) => ({ description: r.description, vendor: r.vendorName, date: r.date, amount: money(r.amountCents) })),
              })),
            ),
          },
        };
      },
    },
  ];
}
