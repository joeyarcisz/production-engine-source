import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readProposal } from "@/components/admin/assistant-chat/proposal";
import { buildProjectAssistantTools } from "@/lib/project-assistant-tools";
import { GATED_TOOL_NAMES } from "@/lib/assistant-approval-executors";

/**
 * The gated tools produced one shape and everything that reads a proposal
 * required another.
 *
 * A tool returned `{ ok: false, requiresApproval: true, toolName, input }`.
 * readProposal, message-history, and both decision routes all key on
 * `__requiresApproval`, with two underscores, and nothing in the repository
 * ever produced that key. So readProposal returned null for every proposal
 * ever made, ApprovalCard never rendered, the proposal never entered thread
 * history, and approve answered 409 "This tool call did not request approval"
 * to a request no button could send.
 *
 * A producer who asked the assistant to remove a crew member, or to send an
 * email, got a bare failed tool result and no card. The six executors in
 * lib/assistant-approval-executors.ts could not be reached from the product
 * at all.
 *
 * These run the real execute() and hand the output to the real reader, so a
 * rename on either side fails here rather than in a producer's chat thread.
 */

const tools = buildProjectAssistantTools({ projectId: "proj_1", tenantId: "ten_1" });

type Execute = (input: unknown, opts?: unknown) => Promise<unknown>;
const run = (name: string, input: unknown) =>
  (tools[name as keyof typeof tools] as unknown as { execute: Execute }).execute(input, {});

/** The gated tools that propose. update_project_fields is deliberately not here. */
const PROPOSING = [
  ["remove_crew_member", { projectCrewId: "pc_1" }],
  ["remove_equipment", { projectEquipmentId: "pe_1" }],
  ["send_email", { to: ["a@b.com"], subject: "Call time", body: "6am" }],
  ["call_internal_api", { path: "/api/production/projects/proj_1", method: "PATCH" }],
  ["resolve_emergency_hospital", {}],
] as const;

test("every proposing tool returns a shape the card can read", async () => {
  for (const [name, input] of PROPOSING) {
    const output = await run(name, input);
    const proposal = readProposal(output);
    assert.notEqual(proposal, null, `${name} produced nothing readProposal understands`);
    assert.notEqual(proposal!.summary, "", `${name} has no summary to show`);
    assert.notEqual(proposal!.actionClass, "unknown", `${name} has no action class`);
    assert.notEqual(proposal!.proposedPayload, undefined, `${name} has no payload to execute`);
    assert.equal(proposal!.decision, undefined, "a fresh proposal is undecided");
  }
});

test("a proposal reports that it has not run", async () => {
  for (const [name, input] of PROPOSING) {
    const output = (await run(name, input)) as { ok?: unknown };
    assert.equal(output.ok, false, `${name} must tell the model the action did not happen`);
  }
});

test("removals carry the payload their executor actually parses", async () => {
  // removeRowSchema is z.object({ id }). The tools take projectCrewId and
  // projectEquipmentId, so approve's `proposedPayload ?? call.args` fallback
  // would have thrown on every approval.
  const crew = readProposal(await run("remove_crew_member", { projectCrewId: "pc_9" }));
  assert.deepEqual(crew!.proposedPayload, { id: "pc_9" });
  const gear = readProposal(await run("remove_equipment", { projectEquipmentId: "pe_9" }));
  assert.deepEqual(gear!.proposedPayload, { id: "pe_9" });
});

test("send_email hands the executor exactly what it validates", async () => {
  const input = { to: ["crew@example.com"], subject: "Wrap", body: "Thanks all" };
  const proposal = readProposal(await run("send_email", input));
  assert.deepEqual(proposal!.proposedPayload, input);
  assert.match(proposal!.summary, /crew@example\.com/);
});

test("a GET through call_internal_api proposes instead of doing nothing", async () => {
  // It used to answer requiresApproval:false and then not make the call, so
  // the read never happened either. The executor holds the producer's session
  // cookie; a tool does not.
  const proposal = readProposal(
    await run("call_internal_api", { path: "/api/production/projects/proj_1", method: "GET" }),
  );
  assert.notEqual(proposal, null);
  assert.equal(proposal!.actionClass, "observe");
  assert.equal(proposal!.reasoning?.risk, "low");
});

test("resolve_emergency_hospital stops accepting an address nothing reads", async () => {
  // resolveEmergencyHospital derives the address from the project's linked
  // location, falling back to shootLocation. The tool used to take an
  // `address` the executor never looked at.
  const source = readFileSync("lib/project-assistant-tools.ts", "utf8");
  const block = source.slice(source.indexOf("resolve_emergency_hospital: tool("));
  assert.doesNotMatch(block.slice(0, 900), /address: z\./);
});

test("no gated tool falls back to the old unprefixed key", async () => {
  for (const [name, input] of PROPOSING) {
    const output = (await run(name, input)) as Record<string, unknown>;
    assert.equal(output.__requiresApproval, true, name);
    assert.equal("requiresApproval" in output, false, `${name} still emits the dead key`);
  }
});

test("every proposing tool name has an executor behind it", () => {
  for (const [name] of PROPOSING) {
    assert.ok(
      (GATED_TOOL_NAMES as readonly string[]).includes(name),
      `${name} proposes but approve would refuse it as not gated`,
    );
  }
});
