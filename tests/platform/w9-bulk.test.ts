import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import type { Payee1099Row } from "../../lib/tax-1099";
import { planBulkW9Requests, w9TargetKey } from "../../lib/w9-bulk";
import { startDatabase } from "./helpers/ephemeral-db";

const row = (overrides: Partial<Payee1099Row>): Payee1099Row => ({
  payeeType: "vendor",
  payeeId: "vendor-1",
  payeeName: "Olympic Grip",
  email: "ap@olympic.test",
  personId: null,
  paymentCount: 1,
  totalPaidCents: 300_000,
  cardOrAppCents: 0,
  reportableCents: 300_000,
  overThreshold: true,
  corporate: false,
  w9: "missing",
  taxClassification: null,
  ...overrides,
});

test("only payees over the line, not corporations, with no W-9 and no open request are asked", () => {
  const plan = planBulkW9Requests([
    row({}),
    row({ payeeId: "under", payeeName: "Under", overThreshold: false }),
    row({ payeeId: "corp", payeeName: "Corp", corporate: true }),
    row({ payeeId: "has", payeeName: "Has W-9", w9: "on_file" }),
    row({ payeeId: "asked", payeeName: "Asked", w9: "requested" }),
    row({ payeeType: "crew", payeeId: "crew-1", payeeName: "Jordan Lee", personId: "person-1", email: "jordan@crew.test" }),
  ]);
  assert.deepEqual(plan.recipients, [
    { target: { kind: "vendor", id: "vendor-1" }, name: "Olympic Grip", email: "ap@olympic.test" },
    { target: { kind: "person", id: "person-1" }, name: "Jordan Lee", email: "jordan@crew.test" },
  ]);
  assert.deepEqual(plan.skipped, []);
});

test("anyone who can't be asked is named with the reason, one person is asked once, unlinked crew are askable", () => {
  const plan = planBulkW9Requests([
    row({ payeeId: "no-email", payeeName: "No Email", email: "  " }),
    row({ payeeType: "crew", payeeId: "crew-9", payeeName: "Unlinked", personId: null, email: "u@crew.test" }),
    row({ payeeType: "crew", payeeId: "crew-1", payeeName: "Jordan Lee", personId: "person-1", email: "jordan@crew.test" }),
    row({ payeeType: "crew", payeeId: "crew-2", payeeName: "Jordan Lee (B cam)", personId: "person-1", email: "jordan@crew.test" }),
  ]);
  assert.deepEqual(plan.skipped, [{ name: "No Email", reason: "no_email" }]);
  assert.deepEqual(
    plan.recipients.map((recipient) => [recipient.name, w9TargetKey(recipient.target)]),
    [
      ["Unlinked", "crew:crew-9"],
      ["Jordan Lee", "person:person-1"],
    ],
  );
});

// --- DB: create once, never email twice, stay in the workspace -------------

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

test("a send creates one request, refuses a second, and cannot reach another workspace", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  // No mail backend in tests: the send is recorded as failed, never delivered.
  delete process.env.RESEND_API_KEY;
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { sendBulkW9Request } = await import("../../lib/w9-bulk");

  const mine = await prismaUnsafe.tenant.create({ data: { slug: "bulk-w9-mine", name: "Mine" } });
  const theirs = await prismaUnsafe.tenant.create({ data: { slug: "bulk-w9-theirs", name: "Theirs" } });
  const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: mine.id, name: "Olympic Grip", contactName: "Dana" } });
  const person = await prismaUnsafe.person.create({ data: { tenantId: mine.id, displayName: "Jordan Lee" } });
  const foreign = await prismaUnsafe.vendor.create({ data: { tenantId: theirs.id, name: "Not Mine" } });

  const send = (target: { kind: "person" | "vendor"; id: string }, name: string) =>
    withTenant({ tenantId: mine.id }, () =>
      sendBulkW9Request({
        tenantId: mine.id,
        requestedBy: { id: "user-1", name: "Producer" },
        recipient: { target, name, email: "payee@example.test" },
        origin: "http://localhost:3000",
        companyName: "Mine",
      }),
    );

  // An email that did not go out leaves nothing behind: reminders never
  // follow an unsent request, so the payee must stay askable.
  const first = await send({ kind: "vendor", id: vendor.id }, "Olympic Grip");
  assert.equal(first.outcome, "failed");
  assert.equal(await prismaUnsafe.w9Request.count({ where: { vendorId: vendor.id } }), 0);
  const retry = await send({ kind: "vendor", id: vendor.id }, "Olympic Grip");
  assert.equal(retry.outcome, "failed");

  const crew = await send({ kind: "person", id: person.id }, "Jordan Lee");
  assert.equal(crew.outcome, "failed");
  assert.equal(await prismaUnsafe.w9Request.count({ where: { personId: person.id } }), 0);

  // Someone asked since the page loaded: never create or email a second one.
  await prismaUnsafe.w9Request.create({
    data: { tenantId: mine.id, vendorId: vendor.id, status: "REQUESTED", lastEmailSentAt: new Date() },
  });
  const again = await send({ kind: "vendor", id: vendor.id }, "Olympic Grip");
  assert.equal(again.outcome, "already_requested");
  assert.equal(await prismaUnsafe.w9Request.count({ where: { vendorId: vendor.id } }), 1);

  const leak = await send({ kind: "vendor", id: foreign.id }, "Not Mine");
  assert.equal(leak.outcome, "not_found");
  assert.equal(await prismaUnsafe.w9Request.count({ where: { vendorId: foreign.id } }), 0);
});

test("an unlinked crew member is linked to a contact before the request, and asked once", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  delete process.env.RESEND_API_KEY;
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { sendBulkW9Request } = await import("../../lib/w9-bulk");

  const tenant = await prismaUnsafe.tenant.create({ data: { slug: "bulk-w9-crew", name: "Crew" } });
  const send = (crewId: string, name: string) =>
    withTenant({ tenantId: tenant.id }, () =>
      sendBulkW9Request({
        tenantId: tenant.id,
        requestedBy: { id: "user-1", name: "Producer" },
        recipient: { target: { kind: "crew", id: crewId }, name, email: "casey@example.test" },
        origin: "http://localhost:3000",
        companyName: "Crew",
      }),
    );

  // No contact matches: one is created from the crew row and linked.
  const casey = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Casey Brooks", role: "Sound Mixer", email: "casey@example.test" },
  });
  const first = await send(casey.id, "Casey Brooks");
  assert.equal(first.outcome, "failed"); // no mail backend in tests
  const linked = await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: casey.id } });
  assert.ok(linked.personId, "the crew member is linked to a contact");
  const person = await prismaUnsafe.person.findUniqueOrThrow({ where: { id: linked.personId! } });
  assert.equal(person.tenantId, tenant.id);
  assert.equal(person.displayName, "Casey Brooks");

  // A second crew record with the same email (crew emails are unique per
  // workspace as typed, so only the case differs) links to the same contact.
  const twin = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Casey B", role: "Boom Op", email: "CASEY@example.test" },
  });
  await send(twin.id, "Casey B");
  const twinAfter = await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: twin.id } });
  assert.equal(twinAfter.personId, linked.personId);
  assert.equal(await prismaUnsafe.person.count({ where: { tenantId: tenant.id } }), 1);

  // Once that person has an open request, another unlinked twin is not asked again.
  await prismaUnsafe.w9Request.create({
    data: { tenantId: tenant.id, personId: linked.personId!, status: "REQUESTED", lastEmailSentAt: new Date() },
  });
  const third = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Casey (2nd unit)", role: "Mixer", email: "Casey@example.test" },
  });
  assert.equal((await send(third.id, "Casey (2nd unit)")).outcome, "already_requested");
  assert.equal(await prismaUnsafe.w9Request.count({ where: { personId: linked.personId! } }), 1);

  // If the person's W-9 already came back, the newly linked crew record is
  // marked on file instead of being asked.
  await prismaUnsafe.w9Request.updateMany({
    where: { personId: linked.personId! },
    data: { status: "RECEIVED", uploadedAt: new Date() },
  });
  const fourth = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Casey (pickups)", role: "Mixer", email: "casey@EXAMPLE.test" },
  });
  assert.equal((await send(fourth.id, "Casey (pickups)")).outcome, "already_on_file");
  assert.equal((await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: fourth.id } })).w9OnFile, true);
});
