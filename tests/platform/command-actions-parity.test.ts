import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("GLM's command-actions route keeps every operation local and tenant-scoped", () => {
  const route = read("app/api/production/projects/[id]/command-actions/route.ts");
  const facilities = read("lib/production-intelligence/emergency-facilities.ts");

  for (const operation of [
    "create_task",
    "draft_email",
    "generate_document",
    "assign_owner",
    "assign_crew",
    "assign_producer",
    "assign_reviewer",
    "mark_resolved",
    "dismiss_with_reason",
    "update_draft",
    "resolve_hospital_from_location",
    "sync_intelligence",
    "generate_discrepancy_report",
  ]) {
    assert.match(route, new RegExp(`"${operation}"`));
  }
  assert.match(route, /export const POST = withTenantRoute\(POSTInner\)/);
  assert.match(route, /prisma\.membership\.findMany/);
  assert.match(route, /project\.tenantId/);
  assert.doesNotMatch(route, /sendActionMessage|sendEmail|resend/i);
  assert.match(facilities, /internal_seeded_emergency_facility_directory/);
  assert.doesNotMatch(facilities, /GOOGLE_MAPS_API_KEY|fetch\(/);
  assert.match(facilities, /status: "needs_confirmation" as const/);
  assert.match(facilities, /status: "needs_source_data" as const/);
  assert.match(facilities, /tenantId: project\.tenantId/);
});

test("emergency hospital resolution keeps GLM's local facility and tenant boundary", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { resolveEmergencyHospitalForProject } =
      await import("../../lib/production-intelligence/emergency-facilities");
    const tenantA = await prisma.tenant.create({
      data: { slug: "hospital-a", name: "Hospital Tenant A" },
    });
    const tenantB = await prisma.tenant.create({
      data: { slug: "hospital-b", name: "Hospital Tenant B" },
    });
    const asA = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantB.id }, fn);
    const client = await asA(() =>
      prisma.client.create({ data: { tenantId: tenantA.id, name: "Hospital Client" } }),
    );
    const project = await asA(() =>
      prisma.project.create({
        data: {
          tenantId: tenantA.id,
          clientId: client.id,
          name: "Fort Worth Vehicle Shoot",
          description: "Vehicle coverage near downtown Fort Worth.",
        },
      }),
    );
    const location = await asA(() =>
      prisma.location.create({
        data: {
          tenantId: tenantA.id,
          name: "Fort Worth Location",
          city: "Fort Worth",
          state: "TX",
          gps: "32.7282, -97.3267",
          status: "CONFIRMED",
        },
      }),
    );
    await asA(() =>
      prisma.projectLocation.create({
        data: {
          tenantId: tenantA.id,
          projectId: project.id,
          locationId: location.id,
          status: "CONFIRMED",
        },
      }),
    );
    await asA(() =>
      prisma.projectBlocker.create({
        data: {
          tenantId: tenantA.id,
          projectId: project.id,
          findingKey: "blocker_blocker_missing_hospital",
          title: "Emergency hospital missing",
          severity: "high",
          reason: "A hospital is required before call.",
          affectedPhase: "pre_pro",
          requiredBefore: "shoot",
        },
      }),
    );

    const resolved = await asA(() =>
      resolveEmergencyHospitalForProject({ projectId: project.id, userRequest: "Set the hospital" }),
    );
    assert.equal(resolved.status, "completed");
    if (resolved.status !== "completed" && resolved.status !== "completed_with_caveat") {
      throw new Error("expected a completed facility result");
    }
    assert.equal(resolved.hospital.name, "JPS Hospital Emergency Department");
    const plan = await asA(() =>
      prisma.safetyPlan.findFirstOrThrow({ where: { projectId: project.id } }),
    );
    assert.equal(plan.tenantId, tenantA.id);
    assert.equal(plan.hospitalName, "JPS Hospital Emergency Department");
    assert.equal(plan.hospitalPhone, "(817) 702-3431");
    const blocker = await asA(() =>
      prisma.projectBlocker.findFirstOrThrow({
        where: { projectId: project.id, findingKey: "blocker_blocker_missing_hospital" },
      }),
    );
    assert.equal(blocker.status, "resolved");

    const foreign = await asB(() =>
      resolveEmergencyHospitalForProject({ projectId: project.id, userRequest: "Set the hospital" }),
    );
    assert.deepEqual(foreign, { status: "failed", reason: "Project not found" });
    assert.equal(await asB(() => prisma.safetyPlan.count()), 0);
  } finally {
    await db.stop();
  }
});
