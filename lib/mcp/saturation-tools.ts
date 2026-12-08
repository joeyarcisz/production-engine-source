/**
 * Read-only MCP tool over the workspace's Saturation sign-in
 * (lib/saturation/import.ts). Same rules as lib/mcp/tools.ts: the route runs
 * every call inside the token's tenant scope. It reads Saturation's project
 * list and says which ones became Production Engine projects, so a model can
 * go straight to get_budget for an imported one.
 */
import { McpToolError, type McpToolDefinition } from "@/lib/mcp/protocol";
import { SaturationError } from "@/lib/saturation/client";
import {
  findSaturationConnection,
  listSaturationProjects,
  listSaturationTransactions,
  recentSaturationTransactions,
} from "@/lib/saturation/import";
import { money } from "@/lib/mcp/tools";
import { McpParamsError } from "@/lib/mcp/protocol";
import { requireTenant, withTenant } from "@/lib/tenant-context";

/** Said instead of an unexplained empty result when no Saturation account is connected. */
export const NO_SATURATION_MESSAGE =
  "No Saturation account is connected to this workspace. An owner or admin can connect one in Production Engine under Company Settings, Integrations.";

/** Turns a Saturation failure into a message that says what to do next. */
function saturationToolError(error: SaturationError): McpToolError {
  return error.message === "This project was not imported from Saturation."
    ? new McpToolError(`${error.message} list_saturation_projects shows which projects were.`)
    : new McpToolError(error.message);
}

export function buildSaturationMcpTools(): McpToolDefinition[] {
  return [
    {
      name: "list_saturation_projects",
      title: "Saturation projects",
      description:
        "Projects in the workspace's connected Saturation account, each with the Production Engine project id it was imported as (null if not imported). Imported budgets refresh from Saturation every night.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        if (!(await findSaturationConnection())) {
          return { connected: false, message: NO_SATURATION_MESSAGE, projects: [] };
        }
        try {
          // MCP runs read-only, but reading Saturation may refresh its sign-in,
          // and Saturation rotates refresh tokens, so the new one must be
          // saved or the connection dies. Only that token write gets a scope.
          const projects = await withTenant({ ...requireTenant(), writable: true }, () =>
            listSaturationProjects(),
          );
          return {
            connected: true,
            projects: projects.map((project) => ({
              saturationProjectId: project.id,
              name: project.name,
              projectType: project.projectType,
              updatedAt: project.updatedAt,
              projectId: project.importedProjectId,
            })),
          };
        } catch (error) {
          if (error instanceof SaturationError) throw saturationToolError(error);
          throw error;
        }
      },
    },
    {
      name: "list_saturation_transactions",
      title: "Saturation transactions",
      description:
        "Card, bank and manual transactions from the connected Saturation account, newest first, each with the Production Engine budget line it is coded to (budgetLineItemId, null when uncoded). scope \"project\" (the default) needs projectId, a Production Engine project imported from Saturation; scope \"workspace\" reads the newest page across every project.",
      inputSchema: {
        type: "object",
        properties: {
          scope: { type: "string", enum: ["project", "workspace"], description: "project (default) or workspace." },
          projectId: { type: "string", description: "A Production Engine project id. Required for scope project." },
          limit: { type: "integer", minimum: 1, maximum: 100, description: "How many rows to return (default 25)." },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const scope = args.scope == null ? "project" : args.scope;
        if (scope !== "project" && scope !== "workspace") {
          throw new McpParamsError("scope must be project or workspace.");
        }
        const projectId = typeof args.projectId === "string" ? args.projectId.trim() : "";
        if (scope === "project" && !projectId) throw new McpParamsError("projectId is required for scope project.");
        const limit = args.limit == null ? 25 : args.limit;
        if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100) {
          throw new McpParamsError("limit must be a whole number from 1 to 100.");
        }
        if (!(await findSaturationConnection())) {
          return { scope, connected: false, message: NO_SATURATION_MESSAGE, count: 0, transactions: [] };
        }
        try {
          // Same reason as above: reading may refresh and save the sign-in.
          const result = await withTenant({ ...requireTenant(), writable: true }, async () =>
            scope === "workspace"
              ? { matchedBy: "workspace" as const, transactions: await recentSaturationTransactions() }
              : listSaturationTransactions(projectId),
          );
          const rows = result.transactions;
          const sorted = [...rows].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
          return {
            scope,
            matchedBy: result.matchedBy,
            count: rows.length,
            total: money(rows.reduce((sum, row) => sum + row.amountCents, 0)),
            uncoded: rows.filter((row) => !row.budgetLineItemId).length,
            transactions: sorted.slice(0, limit).map(({ amountCents, ...row }) => ({
              ...row,
              amount: money(amountCents),
            })),
          };
        } catch (error) {
          if (error instanceof SaturationError) throw saturationToolError(error);
          throw error;
        }
      },
    },
  ];
}
