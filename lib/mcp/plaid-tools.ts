/**
 * Read-only MCP tools over the workspace's connected bank feed
 * (lib/plaid-finance-db.ts). Same rules as lib/mcp/tools.ts: the route runs
 * every call inside the token's tenant scope, the token belongs to a
 * workspace owner or admin, and money leaves as { amount, currency, display }.
 */
import { money } from "@/lib/mcp/tools";
import { McpParamsError, type McpToolDefinition } from "@/lib/mcp/protocol";
import { listUncodedSpend, loadBankCashPosition, recentBankTransactions } from "@/lib/plaid-finance-db";
import { prisma } from "@/lib/prisma";

const MAX_LIMIT = 100;

/** Said instead of an unexplained empty list, so "no bank" never reads as "no spending". */
export const NO_BANK_MESSAGE =
  "No bank account is connected to this workspace. An owner or admin can connect one in Production Engine under Company Settings, Integrations.";

/** Adds NO_BANK_MESSAGE to an empty result when the workspace has no bank connected. */
async function explainIfNoBank<T extends object>(result: T, empty: boolean): Promise<T | (T & { connected: false; message: string })> {
  if (!empty || (await prisma.plaidItem.count()) > 0) return result;
  return { ...result, connected: false, message: NO_BANK_MESSAGE };
}

function limitOf(args: Record<string, unknown>, fallback = 25) {
  const value = args.limit;
  if (value == null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new McpParamsError(`limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  }
  return value;
}

const limitProp = { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: "How many rows to return (default 25)." };

export function buildPlaidMcpTools(): McpToolDefinition[] {
  return [
    {
      name: "get_cash_position",
      title: "Cash position and outlook",
      description:
        "Cash across connected bank accounts, when the feed last synced, and a 30/60/90-day outlook: available cash plus open client invoices due by then, less unpaid crew bills and vendor bills due by then. Every input is listed so the number can be explained.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const position = await loadBankCashPosition();
        const item = (i: { kind: string; label: string; cents: number; dueAt: Date | null }) => ({
          kind: i.kind,
          label: i.label,
          amount: money(i.cents),
          dueAt: i.dueAt ? i.dueAt.toISOString().slice(0, 10) : null,
        });
        return {
          connected: position.connected,
          ...(position.connected ? {} : { message: NO_BANK_MESSAGE }),
          lastSyncedAt: position.lastSyncedAt,
          available: money(position.availableCents),
          lowBalanceWarningLevel: money(position.lowBalanceThresholdCents),
          belowWarningLevel: position.belowThreshold,
          accounts: position.accounts.map((a) => ({
            name: a.name,
            mask: a.mask,
            bank: a.institution,
            type: a.type,
            balance: money(a.cashCents),
            countedAsCash: a.counted,
          })),
          connectionsNeedingAttention: position.needsAttention,
          outlook: position.outlook.horizons.map((h) => ({
            days: h.days,
            available: money(h.availableCents),
            incoming: money(h.incomingCents),
            outgoing: money(h.outgoingCents),
            projected: money(h.projectedCents),
            incomingItems: h.incoming.map(item),
            outgoingItems: h.outgoing.map(item),
          })),
          owedToYouWithNoDueDate: position.outlook.undatedIncoming.map(item),
        };
      },
    },
    {
      name: "list_bank_transactions",
      title: "Recent bank transactions",
      description:
        "Recent transactions from connected bank accounts, newest first. `direction` in is a deposit, out is money leaving. Shows the client invoice a deposit was matched to and the project spend was coded to.",
      inputSchema: {
        type: "object",
        properties: { direction: { type: "string", enum: ["in", "out"] }, limit: limitProp },
        additionalProperties: false,
      },
      run: async (args) => {
        const direction = args.direction;
        if (direction != null && direction !== "in" && direction !== "out") {
          throw new McpParamsError("direction must be in or out.");
        }
        const rows = await recentBankTransactions({ limit: limitOf(args), direction: direction ?? undefined });
        return explainIfNoBank(
          { data: rows.map(({ amountCents, ...row }) => ({ ...row, amount: money(amountCents) })) },
          rows.length === 0,
        );
      },
    },
    {
      name: "list_uncoded_bank_spend",
      title: "Uncoded bank spend",
      description:
        "Outgoing bank transactions not yet coded to a project, marked personal or ignored, with the suggested project (from its prep and shoot dates) and merchant rule. Read-only: coding happens in Money, Bank.",
      inputSchema: { type: "object", properties: { limit: limitProp }, additionalProperties: false },
      run: async (args) => {
        const { rows, total } = await listUncodedSpend(limitOf(args));
        return explainIfNoBank(
          { total, data: rows.map(({ amountCents, ...row }) => ({ ...row, amount: money(amountCents) })) },
          rows.length === 0,
        );
      },
    },
  ];
}
