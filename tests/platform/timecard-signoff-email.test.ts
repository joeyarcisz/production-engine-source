/**
 * The timecard sign-off email (lib/timecard-signoff-email.ts): the builder's
 * escaping and pluralizing, the per-line row listing, and the send guards
 * that never mail a line with no email or nothing left to sign.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { buildTimecardSignoffEmail } from "../../lib/timecard-signoff-email";
import { startDatabase } from "./helpers/ephemeral-db";

test("the builder escapes HTML and pluralizes the day count", () => {
  const one = buildTimecardSignoffEmail({
    recipientName: "Rosa <Delgado>",
    companyName: "Mine & Co",
    projectName: "Spot",
    url: "https://example.test/tc/abc",
    unsignedDays: 1,
  });
  assert.equal(one.subject, "Check your timecards for Spot");
  assert.match(one.html, /Rosa &lt;Delgado&gt;/);
  assert.match(one.html, /Mine &amp; Co/);
  assert.match(one.html, /1 day waiting/);
  assert.doesNotMatch(one.html, /<Delgado>/);

  const many = buildTimecardSignoffEmail({
    recipientName: "Sam",
    companyName: "Mine",
    projectName: "Spot",
    url: "https://example.test/tc/abc",
    unsignedDays: 3,
  });
  assert.match(many.html, /3 days waiting/);
});

test("the builder never contains an em dash", () => {
  const email = buildTimecardSignoffEmail({
    recipientName: "Sam",
    companyName: "Mine",
    projectName: "Spot",
    url: "https://example.test/tc/abc",
    unsignedDays: 2,
  });
  assert.doesNotMatch(email.subject, /\u2014/);
  assert.doesNotMatch(email.text, /\u2014/);
  assert.doesNotMatch(email.html, /\u2014/);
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

test("rows list only crew lines with cards, count unsigned, and null email for crew without one", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  delete process.env.RESEND_API_KEY;
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { listSignoffEmailRows, sendTimecardSignoffEmail } = await import(
    "../../lib/timecard-signoff-email"
  );

  const tenant = await prismaUnsafe.tenant.create({ data: { slug: "signoff-email-a", name: "Mine" } });
  const other = await prismaUnsafe.tenant.create({ data: { slug: "signoff-email-b", name: "Theirs" } });
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const setup = async (tenantId: string) =>
    as(tenantId, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({ data: { tenantId, name: "Client" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const rosaMember = await prisma.crewMember.create({
        data: { tenantId, name: "Rosa Delgado", role: "Gaffer", email: "rosa@example.test" },
      });
      const rosa = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, crewMemberId: rosaMember.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
      });
      // Sam has no linked crew member, so no email.
      const sam = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "Sam Grip", role: "Grip", dayRateCents: 60000 },
      });
      // Alex has no timecards at all: excluded from the rows.
      await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "Alex Swing", role: "Swing", dayRateCents: 55000 },
      });
      const card = (projectCrewId: string, signed: boolean, day: string) =>
        prisma.timecard.create({
          data: {
            tenantId,
            projectId: project.id,
            projectCrewId,
            workDate: new Date(day),
            callTime: "06:30",
            wrapTime: "19:00",
            workedTenths: 120,
            straightTenths: 100,
            overtimeTenths: 20,
            doubleTimeTenths: 0,
            laborCents: 110500,
            totalCents: 130500,
            crewSignedAt: signed ? new Date() : null,
            crewSignedName: signed ? "Rosa Delgado" : null,
          },
        });
      await card(rosa.id, true, "2026-10-01T00:00:00Z");
      await card(rosa.id, false, "2026-10-02T00:00:00Z");
      await card(sam.id, false, "2026-10-01T00:00:00Z");
      return { projectId: project.id, rosaId: rosa.id, samId: sam.id };
    });

  const a = await setup(tenant.id);
  const b = await setup(other.id);

  const rows = await as(tenant.id, () => listSignoffEmailRows(a.projectId));
  assert.deepEqual(
    rows.map((row) => [row.name, row.email, row.unsignedDays, row.lastEmailedAt]),
    [
      ["Rosa Delgado", "rosa@example.test", 1, null],
      ["Sam Grip", null, 1, null],
    ],
  );

  const noEmail = await as(tenant.id, () =>
    sendTimecardSignoffEmail({
      projectId: a.projectId,
      projectCrewId: a.samId,
      origin: "http://localhost:3000",
      companyName: "Mine",
      projectName: "Spot",
    }),
  );
  assert.equal(noEmail, "no_email");

  // Sign Rosa's remaining card, then her line has nothing left to sign.
  await as(tenant.id, () =>
    prismaUnsafe.timecard.updateMany({
      where: { projectCrewId: a.rosaId, crewSignedAt: null },
      data: { crewSignedAt: new Date(), crewSignedName: "Rosa Delgado" },
    }),
  );
  const allSigned = await as(tenant.id, () =>
    sendTimecardSignoffEmail({
      projectId: a.projectId,
      projectCrewId: a.rosaId,
      origin: "http://localhost:3000",
      companyName: "Mine",
      projectName: "Spot",
    }),
  );
  assert.equal(allSigned, "all_signed");

  // Undo the sign so there is something left to mail, then confirm no
  // RESEND_API_KEY fails the send and never stamps the link.
  await as(tenant.id, () =>
    prismaUnsafe.timecard.updateMany({
      where: { projectCrewId: a.rosaId },
      data: { crewSignedAt: null, crewSignedName: null },
    }),
  );
  const failed = await as(tenant.id, () =>
    sendTimecardSignoffEmail({
      projectId: a.projectId,
      projectCrewId: a.rosaId,
      origin: "http://localhost:3000",
      companyName: "Mine",
      projectName: "Spot",
    }),
  );
  assert.equal(failed, "failed");
  const link = await prismaUnsafe.timecardSignoffLink.findFirst({ where: { projectCrewId: a.rosaId } });
  assert.equal(link?.lastEmailedAt, null);
  assert.equal(link?.lastEmailedTo, null);

  // A line from another tenant's job is not found through this project.
  const notFound = await as(tenant.id, () =>
    sendTimecardSignoffEmail({
      projectId: a.projectId,
      projectCrewId: b.rosaId,
      origin: "http://localhost:3000",
      companyName: "Mine",
      projectName: "Spot",
    }),
  );
  assert.equal(notFound, "not_found");

  const missing = await as(tenant.id, () =>
    sendTimecardSignoffEmail({
      projectId: a.projectId,
      projectCrewId: "not-a-real-id",
      origin: "http://localhost:3000",
      companyName: "Mine",
      projectName: "Spot",
    }),
  );
  assert.equal(missing, "not_found");
});
