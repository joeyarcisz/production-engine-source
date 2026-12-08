/**
 * Hand-written parts of the MCP tool reference at /developers/mcp: how the
 * tools are grouped, one example call per tool and an abridged example
 * result. The name, title, description, input schema and read-only flag on
 * that page come from buildMcpTools itself, so they cannot drift.
 *
 * tests/platform/developer-docs.test.ts fails when a tool here is missing
 * from buildMcpTools, when a tool there is missing here, or when an example
 * argument is not a property of the tool's input schema.
 *
 * Example ids are placeholders. Money is { amount (integer cents), currency,
 * display }, as every tool returns it.
 */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type McpToolDoc = {
  name: string;
  /** Arguments for the example tools/call. */
  exampleArgs: Record<string, Json>;
  /** An abridged result: real field names, placeholder values, lists cut to one row. */
  exampleResult: Json;
  /** Anything a caller must know that the tool description does not say. */
  note?: string;
};

export type McpToolGroup = {
  id: string;
  title: string;
  intro: string;
  tools: McpToolDoc[];
};

const PROJECT_ID = "cmexampleproject00000001";
const PROJECT = { id: PROJECT_ID, name: "Spring Spot" };

function money(amount: number): Json {
  return {
    amount,
    currency: "USD",
    display: `$${(amount / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  };
}

export const MCP_TOOL_GROUPS: McpToolGroup[] = [
  {
    id: "workspace",
    title: "Workspace",
    intro: "Identify the connected workspace and find records by name.",
    tools: [
      {
        name: "whoami",
        exampleArgs: {},
        exampleResult: {
          workspace: { id: "cmexampletenant000000001", name: "Example Studio" },
          member: { email: "producer@example.com", role: "OWNER" },
          access: "read",
        },
        note: "access is the granted scope: read, read estimate, or chatgpt:read for a ChatGPT connection.",
      },
      {
        name: "search",
        exampleArgs: { query: "spring", limit: 5 },
        exampleResult: {
          projects: [{ kind: "project", id: PROJECT_ID, name: "Spring Spot", status: "production" }],
          clients: [{ kind: "client", id: "cmexampleclient000000001", name: "Acme Foods" }],
          contacts: [],
          vendors: [],
        },
      },
    ],
  },
  {
    id: "projects",
    title: "Projects and budgets",
    intro: "Projects, their production budgets, actuals and an overall read on how each job is doing.",
    tools: [
      {
        name: "list_projects",
        exampleArgs: { status: "production", limit: 10 },
        exampleResult: {
          data: [
            {
              id: PROJECT_ID,
              name: "Spring Spot",
              status: "production",
              projectType: null,
              client: { id: "cmexampleclient000000001", name: "Acme Foods" },
              startDate: "2026-10-05T12:00:00.000Z",
              endDate: "2026-10-07T12:00:00.000Z",
              updatedAt: "2026-09-28T16:04:11.000Z",
            },
          ],
          nextOffset: 10,
        },
        note: "nextOffset is null on the last page. Pass it back as offset for the next one.",
      },
      {
        name: "get_project",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          id: PROJECT_ID,
          name: "Spring Spot",
          status: "production",
          startDate: "2026-10-05T12:00:00.000Z",
          endDate: "2026-10-07T12:00:00.000Z",
          client: { id: "cmexampleclient000000001", name: "Acme Foods" },
          contact: { id: "cmexamplecontact00000001", name: "Dana Reyes", email: "dana@example.com" },
          invoicedToClient: money(4500000),
          paidByClient: money(2250000),
          purchaseOrdersIssued: money(1210000),
        },
      },
      {
        name: "get_budget",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          project: PROJECT,
          locked: true,
          categories: [
            {
              code: "B",
              name: "Shooting Crew",
              lineType: "BTL",
              estimate: money(620000),
              lines: [
                {
                  id: "cmexampleline00000000001",
                  description: "Director of photography",
                  rateType: "DAY",
                  quantity: 1,
                  days: 2,
                  estimate: money(300000),
                  actual: money(350000),
                },
              ],
            },
          ],
          subtotal: money(3800000),
          insurance: money(76000),
          contingency: money(190000),
          productionFee: money(380000),
          total: money(4446000),
          actualTotal: money(2104500),
          linesOutsideTotals: [],
        },
        note: "budget is null, with a note, when the project has no production budget yet.",
      },
      {
        name: "list_actuals",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          data: [
            {
              id: "cmexampleactual000000001",
              department: "Camera",
              label: "Camera package",
              estimate: money(250000),
              actual: money(265000),
              variance: money(-15000),
              status: "open",
              reconciledAt: null,
            },
          ],
          nextOffset: null,
        },
      },
      {
        name: "budget_status",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          project: PROJECT,
          estimated: money(4446000),
          committed: money(3100000),
          actual: money(2104500),
          clientPrice: money(5200000),
          variance: money(754000),
          isOverBudget: false,
          marginPercent: 14.5,
          burn: { pace: "On pace", shootDaysTotal: 3, shootDaysCompleted: 1, shootDaysRemaining: 2 },
          confidence: { scoreOutOf100: 82, strong: ["Client price is set"], weak: ["No deliverable dates"] },
          risks: [],
          linesMostOverBudget: [],
        },
      },
      {
        name: "job_health",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          project: PROJECT,
          status: "Needs attention",
          riskLevel: "Medium",
          readinessScore: 72,
          blockers: { data: [], truncated: false },
          risks: {
            data: [
              {
                title: "Overdue tasks",
                area: "Schedule",
                severity: "medium",
                why: "Two prep tasks are past their due date.",
                suggestedAction: "Reassign or reschedule the overdue tasks.",
              },
            ],
            truncated: false,
          },
          readinessGaps: { data: [], truncated: false },
        },
        note: "status is one of: On track, Needs attention, At risk, Blocked or critical, Not enough information.",
      },
    ],
  },
  {
    id: "production",
    title: "Production",
    intro: "What is shooting, who is booked, and what is due, read in the workspace's time zone.",
    tools: [
      {
        name: "daily_brief",
        exampleArgs: { days: 7 },
        exampleResult: {
          timeZone: "America/Los_Angeles",
          today: "2026-10-01",
          through: "2026-10-07",
          days: 7,
          shootDays: [
            {
              date: "2026-10-05",
              dayNumber: 1,
              project: PROJECT,
              scheduleDayId: "cmexampleday000000000001",
              callTime: "06:30",
              wrapTime: "18:00",
              location: "Stage 4",
              callSheetStatus: "draft",
            },
          ],
          deliverables: [],
          tasks: [],
          holds: [],
          permits: [],
          truncated: { shootDays: false, deliverables: false, tasks: false, holds: false, permits: false },
        },
      },
      {
        name: "shoot_day",
        exampleArgs: { projectId: PROJECT_ID, date: "2026-10-05" },
        exampleResult: {
          project: PROJECT,
          date: "2026-10-05",
          dayNumber: 1,
          of: 3,
          callTime: "06:30",
          wrapTime: "18:00",
          location: { name: "Stage 4", address: "100 Example Ave" },
          callSheet: { status: "Draft", lunchTime: "12:30", sunrise: "07:21", sunset: "19:02", weather: null, nearestHospital: null },
          crew: { data: [{ name: "Sam Ortiz", role: "Gaffer", callTime: "06:00" }], truncated: false },
          equipment: { data: [{ item: "Camera package", category: "Camera", quantity: 1 }], truncated: false },
        },
        note: "With neither date nor scheduleDayId, the next shoot day on or after today is returned.",
      },
      {
        name: "crew_status",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          project: PROJECT,
          booked: { data: [{ name: "Sam Ortiz", paperworkComplete: false, missing: ["W-9"] }], truncated: false },
          crewLines: {
            data: [
              {
                name: "Sam Ortiz",
                role: "Gaffer",
                booking: "booked",
                dealMemo: "Sent, waiting on signature",
                w9: "Requested",
                contactDetails: "Submitted",
              },
            ],
            truncated: false,
          },
          owedToCrew: { total: money(18450), people: { data: [], truncated: false } },
        },
      },
      {
        name: "deliverables_status",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          timeZone: "America/Los_Angeles",
          today: "2026-10-01",
          counts: { total: 6, late: 1, dueWithin7Days: 2, waitingOnClient: 1, waitingOnUs: 4 },
          nextDue: "2026-10-03",
          late: [
            {
              id: "cmexampledeliverable0001",
              title: ":30 broadcast cut",
              project: PROJECT,
              status: "In edit",
              due: "2026-09-30",
              note: "v2 uploaded, not shared yet",
            },
          ],
          dueSoon: [],
          waitingOnClient: [],
          truncated: false,
        },
        note: "Omit projectId to cover every active project.",
      },
    ],
  },
  {
    id: "money",
    title: "Money",
    intro: "Purchase orders, vendor and client invoices, who owes whom, and the bid pipeline.",
    tools: [
      {
        name: "list_purchase_orders",
        exampleArgs: { projectId: PROJECT_ID, status: "issued" },
        exampleResult: {
          data: [
            {
              id: "cmexamplepo0000000000001",
              number: "PO-1042",
              status: "issued",
              amount: money(480000),
              issuedAt: "2026-09-20T15:00:00.000Z",
              project: PROJECT,
              vendor: { id: "cmexamplevendor000000001", name: "Example Camera Rental" },
              description: "Camera package, 3 days",
              notes: null,
            },
          ],
          nextOffset: null,
        },
      },
      {
        name: "list_vendor_invoices",
        exampleArgs: { projectId: PROJECT_ID },
        exampleResult: {
          data: [
            {
              id: "cmexamplevendorinv000001",
              invoiceNumber: "INV-2231",
              vendor: { id: "cmexamplevendor000000001", name: "Example Camera Rental" },
              purchaseOrder: { id: "cmexamplepo0000000000001", number: "PO-1042", projectId: PROJECT_ID },
              amount: money(480000),
              invoiceDate: "2026-10-08T12:00:00.000Z",
              dueDate: "2026-11-07T12:00:00.000Z",
              notes: null,
            },
          ],
          nextOffset: null,
        },
      },
      {
        name: "list_client_invoices",
        exampleArgs: { status: "sent" },
        exampleResult: {
          data: [
            {
              id: "cmexampleinvoice00000001",
              number: "1007",
              status: "sent",
              isDeposit: true,
              project: PROJECT,
              billTo: { id: "cmexamplecontact00000001", name: "Dana Reyes", company: "Acme Foods" },
              subtotal: money(2250000),
              tax: money(0),
              total: money(2250000),
              issuedAt: "2026-09-15T15:00:00.000Z",
              dueAt: "2026-10-15T15:00:00.000Z",
              paidAt: null,
            },
          ],
          nextOffset: null,
        },
      },
      {
        name: "money_snapshot",
        exampleArgs: {},
        exampleResult: {
          owedToUs: {
            total: money(2250000),
            aging: [{ label: "Current (0-30)", count: 1, total: money(2250000) }],
            invoices: [
              { number: "1007", project: "Spring Spot", billTo: "Dana Reyes", balance: money(2250000), dueAt: "2026-10-15", daysPastDue: 0 },
            ],
            truncated: false,
          },
          weOwe: {
            total: money(498450),
            vendors: money(480000),
            crew: money(18450),
            aging: [],
            bills: [],
            unreadableAmounts: 0,
            truncated: false,
          },
          backlog: { total: money(2950000), projects: [], truncated: false },
        },
        note: "Each list holds the 10 largest rows; truncated says when there are more.",
      },
      {
        name: "pipeline",
        exampleArgs: {},
        exampleResult: {
          openCount: 4,
          totalEstimated: money(18500000),
          totalWeighted: money(7400000),
          byStage: [{ stage: "Bidding", count: 2, estimated: money(9000000), weighted: money(4500000) }],
          opportunities: [
            {
              id: "cmexampleopportunity0001",
              title: "Holiday campaign",
              company: "Acme Foods",
              stage: "Bidding",
              estimatedLow: money(4000000),
              estimatedHigh: money(5000000),
              weighted: money(2250000),
              lastTouch: "2026-09-25",
              daysSinceTouch: 6,
            },
          ],
          notTouchedInOver30Days: [],
          truncated: false,
        },
      },
    ],
  },
  {
    id: "directory",
    title: "Vendors and contacts",
    intro: "The workspace's vendor directory and client-side contacts.",
    tools: [
      {
        name: "list_vendors",
        exampleArgs: { query: "camera" },
        exampleResult: {
          data: [
            {
              id: "cmexamplevendor000000001",
              name: "Example Camera Rental",
              category: "Camera",
              email: "rentals@example.com",
              phone: null,
              website: null,
              city: "Austin",
              state: "TX",
              preferred: true,
              origin: "TENANT",
            },
          ],
          nextOffset: null,
        },
      },
      {
        name: "list_contacts",
        exampleArgs: { query: "acme" },
        exampleResult: {
          data: [
            {
              id: "cmexamplecontact00000001",
              name: "Dana Reyes",
              company: "Acme Foods",
              role: "Agency producer",
              email: "dana@example.com",
              phone: null,
              client: { id: "cmexampleclient000000001", name: "Acme Foods" },
            },
          ],
          nextOffset: null,
        },
      },
    ],
  },
  {
    id: "bank",
    title: "Bank feed",
    intro:
      "Reads the bank accounts an owner or admin connected under Company Settings, Integrations. When no bank is connected, these tools return connected: false with a message instead of an empty list.",
    tools: [
      {
        name: "get_cash_position",
        exampleArgs: {},
        exampleResult: {
          connected: true,
          lastSyncedAt: "2026-10-01T11:00:00.000Z",
          available: money(8420000),
          lowBalanceWarningLevel: money(2500000),
          belowWarningLevel: false,
          accounts: [
            { name: "Operating", mask: "0000", bank: "Example Bank", type: "depository", balance: money(8420000), countedAsCash: true },
          ],
          outlook: [
            {
              days: 30,
              available: money(8420000),
              incoming: money(2250000),
              outgoing: money(498450),
              projected: money(10171550),
              incomingItems: [],
              outgoingItems: [],
            },
          ],
          owedToYouWithNoDueDate: [],
        },
      },
      {
        name: "list_bank_transactions",
        exampleArgs: { direction: "in", limit: 10 },
        exampleResult: {
          data: [
            {
              transactionId: "example-transaction-0001",
              date: "2026-09-30",
              direction: "in",
              description: "Acme Foods",
              pending: false,
              account: "Operating (0000)",
              matchedClientInvoiceId: "cmexampleinvoice00000001",
              codedProjectId: null,
              amount: money(2250000),
            },
          ],
        },
      },
      {
        name: "list_uncoded_bank_spend",
        exampleArgs: { limit: 10 },
        exampleResult: {
          total: 3,
          data: [
            {
              transactionId: "example-transaction-0002",
              date: "2026-09-29",
              description: "Example Hardware",
              pending: false,
              accountName: "Operating",
              rule: null,
              suggestedProject: { id: PROJECT_ID, name: "Spring Spot", reason: "Inside the job's shoot dates" },
              amount: money(8423),
            },
          ],
        },
      },
    ],
  },
  {
    id: "saturation",
    title: "Saturation",
    intro:
      "Reads a Saturation account connected under Company Settings, Integrations. With no account connected, these tools return connected: false with a message.",
    tools: [
      {
        name: "list_saturation_projects",
        exampleArgs: {},
        exampleResult: {
          connected: true,
          projects: [
            {
              saturationProjectId: "example-saturation-project",
              name: "Spring Spot",
              projectType: "commercial",
              updatedAt: "2026-09-28T16:00:00.000Z",
              projectId: PROJECT_ID,
            },
          ],
        },
        note: "projectId is null for a Saturation project that was not imported.",
      },
      {
        name: "list_saturation_transactions",
        exampleArgs: { scope: "project", projectId: PROJECT_ID, limit: 25 },
        exampleResult: {
          scope: "project",
          count: 42,
          total: money(1890000),
          uncoded: 3,
          transactions: [{ date: "2026-09-29", budgetLineItemId: null, amount: money(8423) }],
        },
      },
    ],
  },
  {
    id: "estimates",
    title: "Estimates",
    intro:
      "Only on OAuth connections whose approval included estimates (scope read estimate). Workspace API tokens and ChatGPT connections do not list these tools.",
    tools: [
      {
        name: "start_estimate",
        exampleArgs: {
          brief: "30-second broadcast spot for a snack brand. Two shoot days in Austin, one stage day and one practical kitchen. Director, DP, gaffer, key grip, art department. Delivery in six weeks.",
          clientName: "Acme Foods",
        },
        exampleResult: {
          briefId: "cmexamplebrief0000000001",
          status: "analyzing",
          url: "https://production-engine.com/app/project-engine/briefs/cmexamplebrief0000000001",
          message:
            "The brief is saved and pricing has started. It takes a few minutes. Check with get_estimate using this briefId.",
        },
        note:
          "It needs the workspace's plan in good standing and AI allowance left; otherwise it returns a tool error saying so.",
      },
      {
        name: "get_estimate",
        exampleArgs: { briefId: "cmexamplebrief0000000001" },
        exampleResult: {
          briefId: "cmexamplebrief0000000001",
          title: "Snack brand broadcast spot",
          status: "ready",
          message: "The estimate is ready. These are draft numbers for the producer to review in the app.",
          scenarios: [
            {
              label: "A",
              title: "Two-day shoot",
              description: null,
              estimateNumber: "EST-0142",
              total: money(9850000),
              lineCount: 64,
              topLineGroups: [{ group: "CREW", total: money(2400000) }],
            },
          ],
          url: "https://production-engine.com/app/project-engine/briefs/cmexamplebrief0000000001",
        },
        note: "status is analyzing, ready or failed. While it is analyzing, the message asks you to check again in a minute or two.",
      },
    ],
  },
];

export const MCP_TOOL_DOCS: McpToolDoc[] = MCP_TOOL_GROUPS.flatMap((group) => group.tools);
