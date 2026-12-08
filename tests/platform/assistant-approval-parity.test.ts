import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  classifyRoute,
  __testing as catalogTesting,
} from "../../lib/api-route-catalog";
import {
  GATED_TOOL_NAMES,
  isGatedToolName,
} from "../../lib/assistant-approval-executors";
import { projectAssistantToolNames } from "../../lib/project-assistant-tools";
import {
  missingSpecialtyTools,
  selectSpecialtyTools,
  specialtyToolNames,
} from "../../lib/assistant-specialty";

const routePath =
  "app/api/production/projects/[id]/chat/proposals/[toolCallId]/approve/route.ts";

test("assistant approval route restores the donor proposal execution path", () => {
  const source = readFileSync(routePath, "utf8");
  assert.match(source, /authorizeRequest/);
  assert.match(source, /withTenantRoute/);
  assert.match(source, /findMessageByToolCallId/);
  assert.match(source, /proposal\.proposedPayload \?\? call\.args/);
  assert.match(source, /executeApprovedAssistantAction/);
  assert.match(source, /__decision: "approved"/);
  assert.match(source, /executionResult/);
});

test("all donor historical gated tool names have an approval executor", () => {
  assert.deepEqual(GATED_TOOL_NAMES, [
    "update_project_fields",
    "resolve_emergency_hospital",
    "send_email",
    "remove_crew_member",
    "remove_equipment",
    "call_internal_api",
  ]);
  for (const toolName of GATED_TOOL_NAMES) {
    assert.equal(isGatedToolName(toolName), true);
  }
  assert.equal(isGatedToolName("add_project_task"), false);
});

test("internal route classification keeps money movement forbidden", () => {
  assert.equal(classifyRoute("/api/client-invoices/1/pay", "POST"), "forbidden_money_movement");
  assert.equal(classifyRoute("/api/finance/project-1/efc", "PATCH"), "sensitive_internal");
  assert.equal(classifyRoute("/api/production/projects/1", "DELETE"), "destructive_or_sensitive");
  assert.equal(classifyRoute("/api/production/projects/1", "GET"), "observe");
});

test("route catalog recognizes const-wrapped tenant handlers", () => {
  const methods = catalogTesting.extractMethods(`
    export const GET = withTenantRoute(GET_inner);
    export async function POST() {}
  `);
  assert.deepEqual(methods, ["GET", "POST"]);
});

test("the assistant really has the donor production tools, not just their names", () => {
  // This assertion used to run against a hand-written array of names. The
  // array had drifted: it listed route_kb_query, search_kb, search_rates,
  // search_production_rates, production_rates_graph_expand, multi_kb_search,
  // fetch_related_chunks, fetch_moc and recent_vault_changes, and no builder
  // built any of them. The test passed on the strength of its own list. It
  // now reads the tools the builder returns, so a name can only pass by
  // existing.
  const names = new Set(projectAssistantToolNames());
  const donorNames = [
    "check_crew_availability",
    "search_crew_directory",
    "find_talent",
    "add_crew_member",
    "update_crew_member",
    "remove_crew_member",
    "add_equipment",
    "update_equipment",
    "remove_equipment",
    "find_project_locations",
    "update_primary_contact",
    "log_note",
    "record_client_scope_response",
    "create_shot_list",
    "create_task",
    "link_project_location",
    "resolve_emergency_hospital",
    "sync_project_intelligence",
    "send_email",
    "list_internal_routes",
    "call_internal_api",
    "inventory_lookup",
    "find_persons",
    "get_person_detail",
    "get_project_snapshot",
    "find_open_items",
    "find_similar_past_projects",
    "get_recent_activity",
    "update_project_fields",
    "add_budget_line_items",
    "create_schedule_day",
    "update_schedule_day",
    "create_call_sheet",
    "update_call_sheet",
    "add_project_task",
  ];
  for (const name of donorNames) {
    assert.equal(names.has(name), true, `missing donor assistant tool: ${name}`);
  }
});

test("no assistant tool answers a knowledge question with silence", () => {
  // Nine tools used to sit here: route_kb_query, search_kb, search_rates,
  // search_production_rates, production_rates_graph_expand, multi_kb_search,
  // fetch_related_chunks, fetch_moc and recent_vault_changes. They were nine
  // aliases for one helper that called getEstimatorContext with
  // `includePrivate: true` and a `privateTenantId`, the exact pair that
  // function throws on, because no tenant-keyed private store exists. The
  // throw was swallowed by `.catch(() => "")`, so all nine returned an empty
  // context and an empty source list on every call.
  //
  // A missing tool makes the model say it cannot look something up. A tool
  // that returns "context: nothing" makes it answer from its own weights,
  // which for rates is the confabulation this product replaces.
  const names = new Set(projectAssistantToolNames());
  for (const removed of [
    "route_kb_query",
    "search_kb",
    "search_rates",
    "search_production_rates",
    "production_rates_graph_expand",
    "multi_kb_search",
    "fetch_related_chunks",
    "fetch_moc",
    "recent_vault_changes",
  ]) {
    assert.equal(names.has(removed), false, `${removed} returns nothing and must not be offered`);
  }

  // The root cause, pinned. While getEstimatorContext is a stub that throws on
  // the private options and otherwise returns "", no assistant tool may route
  // through it. Install a real corpus, then build one honest tool and delete
  // this half of the test.
  // Comments stripped first: the block explaining why the tools were removed
  // names the function, and matching that would fail the test on its own
  // explanation.
  const builder = readFileSync("lib/project-assistant-tools.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(builder, /getEstimatorContext/);
  const kb = readFileSync("lib/estimator-kb.ts", "utf8");
  assert.match(
    kb,
    /throw new TenantKnowledgeRetrievalUnavailableError/,
    "if this stub is ever replaced, revisit the tools above",
  );
});

test("every tool a specialty claims exists", () => {
  assert.deepEqual(missingSpecialtyTools(projectAssistantToolNames()), []);
});

test("a specialist is narrower than the producer, which is the point", () => {
  const all = Object.fromEntries(
    projectAssistantToolNames().map((name) => [name, {}]),
  );
  const producer = Object.keys(selectSpecialtyTools(all, "producer"));
  assert.equal(producer.length, projectAssistantToolNames().length);

  for (const specialty of ["cast", "crew", "equipment"] as const) {
    const kept = Object.keys(selectSpecialtyTools(all, specialty));
    assert.ok(
      kept.length < producer.length,
      `${specialty} must not receive the producer's whole toolset`,
    );
    assert.ok(kept.length > 0, `${specialty} must keep some tools`);
    // Reading the project it lives inside is not optional for any of them.
    assert.ok(kept.includes("get_project_snapshot"), specialty);
  }
});

test("a specialist cannot send email or drive an arbitrary internal route", () => {
  const all = Object.fromEntries(
    projectAssistantToolNames().map((name) => [name, {}]),
  );
  for (const specialty of ["cast", "crew", "equipment"] as const) {
    const kept = Object.keys(selectSpecialtyTools(all, specialty));
    for (const wide of ["send_email", "call_internal_api", "list_internal_routes"]) {
      assert.equal(kept.includes(wide), false, `${specialty} kept ${wide}`);
    }
  }
  // Not a security claim: both already return requiresApproval and execute
  // nothing. This is about a crew panel not offering to mail a client.
  assert.ok(specialtyToolNames().length > 0);
});
