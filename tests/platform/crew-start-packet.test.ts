/**
 * Crew start packet (lib/crew-start-packet.ts): one link per crew line, a
 * status readout across deal memo / W-9 / contact, and a contact form that
 * can only ever write its own crew line in its own workspace.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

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

test("a crew line's start packet link is idempotent, resolves only its own line, saves contact details in its own tenant, and counts status correctly", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { resolveCrewStartPacketToken } = await import("../../lib/public-tokens");
  const {
    buildCrewStartPacketUrl,
    getOrCreateCrewStartPacketLink,
    saveCrewStartPacketContact,
    getCrewStartPacketStatus,
    findDealMemoToken,
    CrewStartPacketContactSchema,
  } = await import("../../lib/crew-start-packet");

  const tenant = await prisma.tenant.create({ data: { slug: "start-packet-a", name: "Start Packet A" } });
  const other = await prisma.tenant.create({ data: { slug: "start-packet-b", name: "Start Packet B" } });
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const setup = async (tenantId: string) =>
    as(tenantId, async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Client" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const person = await prisma.person.create({ data: { tenantId, displayName: "Rosa Delgado" } });
      const crewMember = await prisma.crewMember.create({
        data: { tenantId, personId: person.id, name: "Rosa Delgado", role: "Gaffer" },
      });
      const rosa = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, crewMemberId: crewMember.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
      });
      const sam = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "Sam Grip", role: "Grip" },
      });
      return { projectId: project.id, personId: person.id, crewMemberId: crewMember.id, rosaId: rosa.id, samId: sam.id };
    });
  const a = await setup(tenant.id);
  const b = await setup(other.id);

  const first = await as(tenant.id, () => getOrCreateCrewStartPacketLink(a.projectId, a.rosaId));
  const again = await as(tenant.id, () => getOrCreateCrewStartPacketLink(a.projectId, a.rosaId));
  assert.equal(again.token, first.token, "one link per crew line");
  assert.match(first.token, /^[0-9a-f]{64}$/);
  assert.equal(buildCrewStartPacketUrl("https://app.example.com/", first.token), `https://app.example.com/start/${first.token}`);

  const link = await resolveCrewStartPacketToken(first.token);
  assert.ok(link);
  assert.equal(link.tenantId, tenant.id);
  assert.equal(link.projectCrewId, a.rosaId);
  assert.equal(await resolveCrewStartPacketToken("not-a-token"), null);

  // Status starts empty: no deal memo, no W-9, no contact.
  let status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.deepEqual(status, { dealMemo: "not_ready", w9: "not_requested", contact: "missing", doneCount: 0, total: 3 });

  // A blank submit (no phone, no emergency contact) is refused by the schema.
  assert.equal(CrewStartPacketContactSchema.safeParse({}).success, false);

  const goodContact = CrewStartPacketContactSchema.parse({
    phone: " (555) 000-1111 ",
    mailingStreet: "12 Ocean Ave",
    mailingCity: "Venice",
    mailingState: "CA",
    mailingZip: "90291",
    emergencyContactName: "Sam Grip",
    emergencyContactPhone: "555-000-2222",
  });

  const saved = await as(tenant.id, () => saveCrewStartPacketContact(link, goodContact));
  assert.deepEqual(saved, { ok: true });

  const otherLineSave = await as(tenant.id, () =>
    saveCrewStartPacketContact({ projectId: a.projectId, projectCrewId: a.samId }, goodContact),
  );
  assert.equal(otherLineSave.ok, true, "a different link on the same job writes only its own line");

  const rosaRow = await as(tenant.id, () => prisma.projectCrew.findFirstOrThrow({ where: { id: a.rosaId } }));
  assert.equal(rosaRow.contactPhone, "(555) 000-1111");
  assert.equal(rosaRow.mailingCity, "Venice");
  assert.ok(rosaRow.contactSubmittedAt);
  const samRow = await as(tenant.id, () => prisma.projectCrew.findFirstOrThrow({ where: { id: a.samId } }));
  assert.ok(samRow.contactSubmittedAt, "sam's own save landed on sam's line");
  assert.equal(samRow.contactPhone, "(555) 000-1111");

  // Deal memo. A DRAFT memo is refused by the public signer route
  // (getPublicDocumentAccess), so it reads not_ready with no link; only a
  // SENT or VIEWED memo offers "Review and sign"; COMPLETED reads signed.
  const template = await as(tenant.id, () =>
    prisma.documentTemplate.create({
      data: { tenantId: tenant.id, name: "Crew Deal Memo", slug: "crew-deal-memo", category: "CREW", description: "Memo", isExternal: true, fieldSchema: { sections: [] } },
    }),
  );
  const memo = await as(tenant.id, () =>
    prisma.document.create({
      data: { tenantId: tenant.id, templateId: template.id, projectId: a.projectId, projectCrewId: a.rosaId, status: "DRAFT" },
    }),
  );
  status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.equal(status.dealMemo, "not_ready", "a DRAFT memo is not signable yet");
  assert.equal(await as(tenant.id, () => findDealMemoToken(a.rosaId)), null, "no link to a DRAFT memo the signer page would 404");
  assert.equal(status.contact, "done");
  assert.equal(status.doneCount, 1);

  await as(tenant.id, () => prisma.document.update({ where: { id: memo.id }, data: { status: "SENT" } }));
  status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.equal(status.dealMemo, "to_sign");
  assert.equal(await as(tenant.id, () => findDealMemoToken(a.rosaId)), memo.token);

  await as(tenant.id, () => prisma.document.update({ where: { id: memo.id }, data: { status: "VIEWED" } }));
  assert.equal((await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId))).dealMemo, "to_sign");
  assert.equal(await as(tenant.id, () => findDealMemoToken(a.rosaId)), memo.token);

  await as(tenant.id, () => prisma.document.update({ where: { id: memo.id }, data: { status: "COMPLETED" } }));
  status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.equal(status.dealMemo, "signed");
  assert.equal(status.doneCount, 2);
  assert.equal(await as(tenant.id, () => findDealMemoToken(a.rosaId)), null, "a signed memo needs no sign link");

  // W-9: an open request reads requested; w9OnFile reads on_file even with no request.
  await as(tenant.id, () =>
    prisma.w9Request.create({ data: { tenantId: tenant.id, personId: a.personId, status: "REQUESTED" } }),
  );
  status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.equal(status.w9, "requested");

  await as(tenant.id, () => prisma.crewMember.update({ where: { id: a.crewMemberId }, data: { w9OnFile: true } }));
  status = await as(tenant.id, () => getCrewStartPacketStatus(a.rosaId));
  assert.equal(status.w9, "on_file");
  assert.equal(status.doneCount, 3);

  // Tenant isolation: another workspace's line is untouched and out of reach.
  const bLink = await as(other.id, () => getOrCreateCrewStartPacketLink(b.projectId, b.rosaId));
  assert.notEqual(bLink.token, first.token);
  const bResolved = await resolveCrewStartPacketToken(bLink.token);
  assert.equal(bResolved?.tenantId, other.id);
  const bLine = await as(other.id, () => prisma.projectCrew.findFirstOrThrow({ where: { id: b.rosaId } }));
  assert.equal(bLine.contactPhone, null, "another workspace's line was never written");
});

test("revoking a crew line's start packet link kills the old URL, a re-copy mints a new one, and another workspace cannot revoke it", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { resolveCrewStartPacketToken } = await import("../../lib/public-tokens");
  const { getOrCreateCrewStartPacketLink, revokeCrewStartPacketLink } = await import("../../lib/crew-start-packet");

  const tenant = await prisma.tenant.create({ data: { slug: "start-packet-revoke-a", name: "Revoke A" } });
  const other = await prisma.tenant.create({ data: { slug: "start-packet-revoke-b", name: "Revoke B" } });
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const { projectId, crewId } = await as(tenant.id, async () => {
    const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const project = await prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const line = await prisma.projectCrew.create({
      data: { tenantId: tenant.id, projectId: project.id, name: "Terrence Boyd", role: "Grip" },
    });
    return { projectId: project.id, crewId: line.id };
  });

  const first = await as(tenant.id, () => getOrCreateCrewStartPacketLink(projectId, crewId));
  assert.ok(await resolveCrewStartPacketToken(first.token), "the link resolves before revoke");

  // Another workspace cannot reach this line's link.
  assert.equal(await as(other.id, () => revokeCrewStartPacketLink(crewId)), false);
  assert.ok(await resolveCrewStartPacketToken(first.token), "a foreign revoke left the link alive");

  assert.equal(await as(tenant.id, () => revokeCrewStartPacketLink(crewId)), true);
  assert.equal(await resolveCrewStartPacketToken(first.token), null, "the revoked URL no longer resolves");
  assert.equal(await as(tenant.id, () => revokeCrewStartPacketLink(crewId)), false, "nothing left to revoke");

  const second = await as(tenant.id, () => getOrCreateCrewStartPacketLink(projectId, crewId));
  assert.notEqual(second.token, first.token, "copying again mints a new token");
  assert.equal(await resolveCrewStartPacketToken(first.token), null, "the old URL stays dead");
  assert.ok(await resolveCrewStartPacketToken(second.token));
  const line = await as(tenant.id, () => prisma.projectCrew.findFirst({ where: { id: crewId } }));
  assert.ok(line, "revoking leaves the crew line in place");
});
