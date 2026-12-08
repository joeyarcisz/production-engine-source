import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("project-to-brief seeding consumes the landed donor project fields", async () => {
  const source = await read("app/api/scope-engine/projects/[id]/seed-brief/route.ts");
  assert.match(source, /budgetLowCents: true/);
  assert.match(source, /deliverableItems: \{/);
  assert.match(source, /formatAdminDate\(project\.startDate\)/);
  assert.match(source, /budgetHintCents = project\.budgetLowCents/);
  assert.match(source, /market: project\.shootLocation/);
  assert.doesNotMatch(source, /CLONE-NOTE/);
});

test("estimate conversion restores donor project lifecycle and budget hints", async () => {
  const source = await read("app/api/estimates/[id]/convert/route.ts");
  assert.match(source, /status: "pre_production"/);
  assert.match(source, /phase: statusToPhase\("pre_production"\)/);
  assert.match(source, /budgetLowCents: estimate\.totalCents/);
  assert.match(source, /budgetHighCents: estimate\.totalCents/);
});

test("public production documents render the landed location relations", async () => {
  const [shotList, schedule, scheduleRoute, header] = await Promise.all([
    read("app/sl/[token]/page.tsx"),
    read("app/sds/[token]/page.tsx"),
    read("app/api/production/shoot-day-schedules/[id]/route.ts"),
    read("components/admin/production/project-shell/ProjectShellHeader.tsx"),
  ]);

  assert.match(shotList, /location: \{ select: \{ name: true \} \}/);
  assert.match(shotList, /label: "Location"/);
  assert.match(schedule, /block\.location\?\.name/);
  assert.match(scheduleRoute, /location: \{ select: \{ id: true, name: true \} \}/);
  assert.match(header, /\/app\/production\/projects\/\$\{projectId\}\/book/);
  assert.doesNotMatch(`${shotList}\n${schedule}\n${header}`, /CLONE-NOTE/);
});
