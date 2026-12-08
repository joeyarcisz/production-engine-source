/**
 * Crew sign-off on timecards (lib/timecard-signoff.ts): one link per crew
 * line, a signature that only covers the hours the crew member was shown, and
 * links that cannot reach another line's or another workspace's cards.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timecardHoursKey } from "../../lib/timecard-signoff";
import { startDatabase } from "./helpers/ephemeral-db";

const base = {
  workDate: new Date("2026-10-01T00:00:00Z"),
  callTime: "06:30",
  mealOutTime: "12:00",
  mealInTime: "12:30",
  wrapTime: "19:00",
  totalCents: 130500,
};

test("the hours key changes with the hours and the pay, not with anything else", () => {
  const key = timecardHoursKey(base);
  assert.equal(key, "2026-10-01|06:30|12:00|12:30|19:00|130500");
  assert.notEqual(timecardHoursKey({ ...base, wrapTime: "19:30" }), key);
  assert.notEqual(timecardHoursKey({ ...base, totalCents: 130600 }), key);
  assert.notEqual(timecardHoursKey({ ...base, mealOutTime: null, mealInTime: null }), key);
});

test("editing a card's hours clears the crew sign-off; the public route is rate limited and runs in the link's tenant", () => {
  const edit = readFileSync("app/api/production/projects/[id]/timecards/[timecardId]/route.ts", "utf8");
  assert.match(edit, /data: \{ \.\.\.priced\.data, \.\.\.CLEAR_CREW_SIGNOFF \}/);
  const publicRoute = readFileSync("app/api/tc/[token]/route.ts", "utf8");
  assert.match(publicRoute, /rateLimitGuard\(RATE_LIMITS\.timecardSignoff\)/);
  assert.match(publicRoute, /withTenant\(\{ tenantId: link\.tenantId \}/);
  assert.match(publicRoute, /refuseIfProjectClosed\(link\.projectId, "sign a timecard"\)/);
  const linkRoute = readFileSync("app/api/production/projects/[id]/timecards/signoff-link/route.ts", "utf8");
  assert.match(linkRoute, /assertRelationTenant\(prisma\.projectCrew, parsed\.data\.projectCrewId\)/);
});

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("a crew line's link signs and flags only its own cards, and only the hours it was shown", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { resolveTimecardSignoffToken } = await import("../../lib/public-tokens");
  const { applySignoffAction, getOrCreateTimecardSignoffLink, timecardProgressByProject } = await import(
    "../../lib/timecard-signoff"
  );

  const tenant = await prisma.tenant.create({ data: { slug: "signoff-a", name: "Signoff A" } });
  const other = await prisma.tenant.create({ data: { slug: "signoff-b", name: "Signoff B" } });
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const setup = async (tenantId: string) =>
    as(tenantId, async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Client" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const rosa = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
      });
      const sam = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "Sam Grip", role: "Grip", dayRateCents: 60000 },
      });
      const card = (projectCrewId: string) =>
        prisma.timecard.create({
          data: {
            ...base,
            tenantId,
            projectId: project.id,
            projectCrewId,
            workedTenths: 120,
            straightTenths: 100,
            overtimeTenths: 20,
            doubleTimeTenths: 0,
            laborCents: 110500,
          },
        });
      return { projectId: project.id, rosaId: rosa.id, rosaCard: await card(rosa.id), samCard: await card(sam.id) };
    });
  const a = await setup(tenant.id);
  const b = await setup(other.id);

  const first = await as(tenant.id, () => getOrCreateTimecardSignoffLink(a.projectId, a.rosaId));
  const again = await as(tenant.id, () => getOrCreateTimecardSignoffLink(a.projectId, a.rosaId));
  assert.equal(again.token, first.token, "one link per crew line");
  assert.match(first.token, /^[0-9a-f]{64}$/);

  const link = await resolveTimecardSignoffToken(first.token);
  assert.ok(link);
  assert.equal(link.tenantId, tenant.id);
  assert.equal(await resolveTimecardSignoffToken("not-a-token"), null);

  const run = (action: Parameters<typeof applySignoffAction>[1]) =>
    as(link.tenantId, () => applySignoffAction(link, action));
  const rosaKey = timecardHoursKey(a.rosaCard);

  assert.deepEqual(
    await run({ action: "sign", timecardId: a.samCard.id, seenHours: rosaKey, name: "Rosa Delgado" }),
    { ok: false, status: 404, error: "That timecard is not on this link." },
    "another crew line's card is out of reach",
  );
  assert.deepEqual(
    await run({ action: "sign", timecardId: b.rosaCard.id, seenHours: rosaKey, name: "Rosa Delgado" }),
    { ok: false, status: 404, error: "That timecard is not on this link." },
    "another workspace's card is out of reach",
  );

  // The producer approves while Rosa reads: approval does not bounce her sign.
  await as(tenant.id, () => prisma.timecard.update({ where: { id: a.rosaCard.id }, data: { approvedAt: new Date() } }));
  assert.deepEqual(await run({ action: "sign", timecardId: a.rosaCard.id, seenHours: rosaKey, name: "Rosa Delgado" }), { ok: true });
  let saved = await as(tenant.id, () => prisma.timecard.findFirstOrThrow({ where: { id: a.rosaCard.id } }));
  assert.equal(saved.crewSignedName, "Rosa Delgado");
  assert.ok(saved.crewSignedAt);

  // Flagging replaces the signature, and signing again replaces the flag.
  assert.deepEqual(await run({ action: "flag", timecardId: a.rosaCard.id, seenHours: rosaKey, note: "Wrap was 7:30" }), { ok: true });
  saved = await as(tenant.id, () => prisma.timecard.findFirstOrThrow({ where: { id: a.rosaCard.id } }));
  assert.equal(saved.crewSignedAt, null);
  assert.equal(saved.crewFlagNote, "Wrap was 7:30");

  // The producer changes the hours: a sign against the old hours is refused.
  await as(tenant.id, () =>
    prisma.timecard.update({ where: { id: a.rosaCard.id }, data: { wrapTime: "19:30", totalCents: 138000 } }),
  );
  const stale = await run({ action: "sign", timecardId: a.rosaCard.id, seenHours: rosaKey, name: "Rosa Delgado" });
  assert.equal(stale.ok, false);
  assert.equal(stale.ok ? 0 : stale.status, 409);

  const progress = await as(tenant.id, () => timecardProgressByProject([a.projectId, b.projectId]));
  assert.deepEqual(progress.get(a.projectId), { total: 2, approved: 1, signed: 0, flagged: 1 });
  assert.equal(progress.has(b.projectId), false, "another workspace's job is not counted");

  const otherCard = await as(other.id, () => prisma.timecard.findFirstOrThrow({ where: { id: b.rosaCard.id } }));
  assert.equal(otherCard.crewSignedAt, null);
  assert.equal(otherCard.crewFlaggedAt, null);
});
