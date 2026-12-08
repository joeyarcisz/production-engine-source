import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * "Suggest Next Move" was inert, in three separate ways at once.
 *
 * The route returned `opportunity.nextAction`, the producer's own note handed
 * back, and stamped it `model: "production-engine-rules"`. Nothing rendered
 * the run it wrote. And the panel above the button is computed
 * deterministically from data the button never touched, so `router.refresh()`
 * redrew the identical page. A producer clicked, waited, and watched nothing
 * happen, while a database row was written every time.
 *
 * The producer's own rating had the mirror problem: the feedback route wrote
 * `producerAction` and nothing ever read it, so a rejected suggestion came
 * back unchanged on the next run.
 *
 * These are structural, because the failure was structural. The behaviour of
 * the model call itself is not something a unit test can pin.
 */

const read = (rel: string) => readFileSync(rel, "utf8");

/**
 * The same file with its comments removed.
 *
 * Every "this no longer happens" assertion below has to run against code, not
 * prose. The modules involved explain the defect they replaced, in comments
 * that quote it verbatim, and a naive doesNotMatch reads those quotes as the
 * defect still being present.
 */
const readCode = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

test("the strategy route runs a real read, not an echo of the producer's own note", () => {
  const route = readCode("app/api/people/opportunities/[id]/strategy/route.ts");
  assert.match(route, /runOpportunityStrategy/);
  assert.doesNotMatch(
    route,
    /recommendedAction:\s*\n?\s*opportunity\.nextAction/,
    "handing the producer their own note back is the defect this replaced",
  );
  assert.doesNotMatch(
    route,
    /production-engine-rules/,
    "a rules stamp on a route that runs no rules mislabels every row it writes",
  );
});

test("the strategy is rendered, or the run is written for nobody", () => {
  const panel = read("components/admin/OpportunityIntelligencePanel.tsx");
  for (const field of ["headline", "narrative", "recommendedMove", "openQuestions"]) {
    assert.match(
      panel,
      new RegExp(`strategy\\.${field}`),
      `${field} is generated and paid for; not rendering it wastes the call`,
    );
  }
  const page = read("app/app/pipeline/[id]/page.tsx");
  assert.match(page, /latestOpportunityStrategy/, "a strategy must survive a page reload");
  assert.match(page, /strategy=\{strategy\}/);
});

test("the panel still refuses to render the deterministic baseline as insight", () => {
  const panel = readCode("components/admin/OpportunityIntelligencePanel.tsx");
  assert.match(
    panel,
    /void baseline;/,
    "NO-DASHBOARD-THEATER: the regex heuristics look like insight and are not",
  );
  for (const field of ["projectDna", "riskSignal", "relationshipMomentum"]) {
    assert.doesNotMatch(
      panel,
      new RegExp(`baseline\\.${field}`),
      `rendering baseline.${field} reinstates the chips that were deliberately stripped`,
    );
  }
});

test("nothing renders until a producer has asked for something", () => {
  const panel = read("components/admin/OpportunityIntelligencePanel.tsx");
  assert.match(
    panel,
    /\{\(strategy \|\| error\) && \(/,
    "an empty strategy card is exactly the zero-value tile the panel exists without",
  );
});

test("the producer's rating is written and then actually read back", () => {
  assert.match(
    read("components/admin/OpportunityWorkspace.tsx"),
    /assistant-runs\/\$\{strategy\.runId\}\/feedback/,
    "producerAction stays null forever unless some control writes it",
  );
  const feedback = read("lib/opportunity-feedback.ts");
  assert.match(feedback, /producerAction: \{ in: \[/);
  assert.match(
    read("lib/opportunity-ai.ts"),
    /loadOpportunityPriorDecisions/,
    "reading the rating back into the prompt is the entire point of collecting it",
  );
});

test("the trigger is reachable without an inbound message", () => {
  const thread = readCode("components/admin/OpportunityMessageThread.tsx");
  assert.doesNotMatch(
    thread,
    /Suggest Next Move/,
    "the old placement hid the trigger behind an inbound message, so a fresh opportunity had none",
  );
  assert.match(read("components/admin/OpportunityIntelligencePanel.tsx"), /Suggest Next Step/);
});

test("the strategy result is shown directly, not chased through a page refresh", () => {
  const workspace = readCode("components/admin/OpportunityWorkspace.tsx");
  assert.match(workspace, /setStrategy\(\{/);
  assert.doesNotMatch(
    workspace,
    /router\.refresh\(\)/,
    "refreshing redraws a deterministic panel from unchanged data, which is why the old button looked broken",
  );
});

test("the workspace name is tenant data, never a literal", () => {
  const source = readCode("lib/opportunity-ai.ts");
  assert.match(source, /tenantConfig\.findFirst/);
  assert.match(source, /buildStrategySystemPrompt\(companyName\)/);
  assert.doesNotMatch(
    source,
    /Texas|Geared Like|GLAM/i,
    "the donor prompt named one company and its home state; both are tenant data here",
  );
});

test("money crosses the cents boundary exactly once", () => {
  const source = readCode("lib/opportunity-ai.ts");
  assert.match(source, /valueLowCents \/ 100/);
  assert.match(source, /totalCents \/ 100/);
  assert.doesNotMatch(
    source,
    /estimatedValueLow: opportunity\.valueLowCents,/,
    "handing raw cents to the rules engine quotes every deal at 100x",
  );
});

test("the model call rides out a rate limit like every other awaited call", () => {
  assert.match(read("lib/opportunity-ai.ts"), /withModelGatewayRetry/);
});

test("a run written by the old route reads as no strategy, not half of one", () => {
  const source = read("lib/opportunity-ai.ts");
  assert.match(
    source,
    /strategyToolSchema\.safeParse\(run\.output\)/,
    "old rows hold { recommendedAction, stage }; rendering that shape would throw or show blanks",
  );
  assert.match(source, /if \(!parsed\.success\) return null;/);
});
