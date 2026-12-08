/**
 * The crew roster a producer can search must be the crew roster a producer can
 * book, rate, and hold. Four breaks stood between those two sentences.
 *
 *  1. `CrewMember.personId` is nullable and the whole booking path went through
 *     Person: the picker queried Person only, and the booking POST rejected any
 *     body without `personId`. A crew row with no Person was searchable in the
 *     directory and absent from the booking picker with no message saying why.
 *  2. /app/crew read every row with no `take:` and filtered in the browser, so
 *     the Role dropdown did exact string equality against a free-text column
 *     and the page shipped the entire table to render 50 lines of it.
 *  3. The project Crew tab rendered day rate, kit fee, and notes as read-only
 *     text. Crew added by CrewBot or "+ From CRM" (which sends kitFee null and
 *     notes null) could only get a rate by being removed and re-added.
 *  4. The holds page offered hand-added ProjectCrew rows with `row.name` as the
 *     resource id, and the API validated `resourceId` as `.cuid()`, so the
 *     producer got a generic cuid complaint from an option the page offered.
 *
 * These assertions are the contract. Every DB-backed case runs against a real
 * Postgres through tests/platform/helpers/ephemeral-db.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/* ------------------------------------------------------------------ *
 * 1. Role matching: a free-text column needs whole-word matching.
 * ------------------------------------------------------------------ */

test("the role filter matches the spellings the directory actually holds", async () => {
  const { crewRoleMatches } = await import("../../lib/crew-role-match");

  // Exact equality found only the first of these.
  assert.equal(
    crewRoleMatches("Director of Photography", null, "Director of Photography"),
    true,
  );
  assert.equal(
    crewRoleMatches("Director of Photography / Cinematographer", null, "Director of Photography"),
    true,
  );
  assert.equal(
    crewRoleMatches("DP", null, "Director of Photography"),
    true,
    "the commonest spelling of the commonest role must match",
  );
  assert.equal(
    crewRoleMatches(null, "Cinematographer", "Director of Photography"),
    true,
    "headlinePosition carries the role for imported rows with a generic role",
  );
  assert.equal(crewRoleMatches("Gaffer", null, "Director of Photography"), false);
});

test("a two-letter alias never matches the middle of an unrelated word", async () => {
  const { crewRoleMatches } = await import("../../lib/crew-role-match");
  assert.equal(
    crewRoleMatches("Scenic Painter", null, "Production Assistant"),
    false,
    'the "PA" alias must be a whole word, or a painter is a production assistant',
  );
  assert.equal(crewRoleMatches("PA", null, "Production Assistant"), true);
  assert.equal(crewRoleMatches("Set PA", null, "Production Assistant"), true);
});

test("the Postgres regex and the in-memory matcher agree on word boundaries", async () => {
  const { crewRoleRegex } = await import("../../lib/crew-role-match");
  const pattern = crewRoleRegex("Production Assistant");
  assert.ok(pattern, "a canonical role must produce a pattern");
  // POSIX classes are Postgres-only, so assert the boundary shape rather than
  // running the pattern through the JS engine.
  assert.match(pattern!, /\[\^\[:alnum:\]\]/);
  assert.match(pattern!, /\bpa\b/);
});

/* ------------------------------------------------------------------ *
 * 2. The crew directory pages and filters on the server.
 * ------------------------------------------------------------------ */

test("the crew directory reads one page, not the whole roster", () => {
  const page = read("app/app/crew/page.tsx");
  assert.match(page, /take:\s*(PAGE_SIZE|\d+)/, "the crew read must be capped");
  assert.match(page, /skip:/, "a capped read with no skip is page one forever");
  assert.match(page, /count\(/, "the producer needs the true total, not the page length");
});

test("the crew directory filters and searches on the server", () => {
  const page = read("app/app/crew/page.tsx");
  for (const param of ["q", "role", "metro", "dept", "tier", "contact", "page"]) {
    assert.match(
      page,
      new RegExp(`\\b${param}\\??:`),
      `searchParams must carry ${param}; a client-side filter over one page searches only that page`,
    );
  }
  const client = read("app/app/crew/CrewPageClient.tsx");
  assert.doesNotMatch(
    client,
    /crew\.filter\(/,
    "filtering the page prop in the browser silently searches only the current page",
  );
});

test("the crew table no longer runs its own second search box", () => {
  const table = read("components/admin/CrewTable.tsx");
  assert.doesNotMatch(
    table,
    /placeholder="Search crew\.\.\."/,
    "two search boxes over different columns disagree with each other",
  );
});

test("the removed Network tab could never have returned a row", async () => {
  // The scope tabs are gone from CrewPageClient. This is the reason, asserted
  // rather than claimed: the network branch asked for OTHER tenants' crew, and
  // the scoping extension AND-s this tenant's id into every findMany where, so
  // the two predicates contradict.
  const { applyTenantScope } = await import("../../lib/tenant-scope");
  const scoped = applyTenantScope(
    {
      model: "CrewMember",
      operation: "findMany",
      args: { where: { deletedAt: null, isShared: true, tenantId: { not: "t1" } } },
    },
    { tenantId: "t1" },
  );
  const conditions = (scoped.where as { AND: Array<Record<string, unknown>> }).AND;
  assert.deepEqual(conditions[0].tenantId, { not: "t1" });
  assert.equal(conditions[1].tenantId, "t1");

  const client = read("app/app/crew/CrewPageClient.tsx");
  assert.doesNotMatch(client, /scope=network/);
});

test("the crew directory is off the unbounded-read allowlist", async () => {
  const { UNBOUNDED_READ_ALLOWLIST } = await import("../../lib/list-payload-scan");
  assert.equal(
    Object.hasOwn(UNBOUNDED_READ_ALLOWLIST, "app/app/crew/page.tsx"),
    false,
    "the allowlist entry is the standing debt marker; paginating the page retires it",
  );
});

/* ------------------------------------------------------------------ *
 * 3. Rates on the project crew table without delete-and-re-add.
 * ------------------------------------------------------------------ */

test("day rate, kit fee, and notes are editable in place on the project crew table", () => {
  const tab = read("app/app/production/projects/[id]/tabs/CrewTab.tsx");
  assert.match(tab, /method:\s*"PATCH"/, "an editable cell has to save somewhere");
  for (const field of ["dayRate", "kitFee", "notes"]) {
    assert.match(
      tab,
      new RegExp(`InlineEditableCell[\\s\\S]{0,600}?${field}`),
      `${field} must be editable in the row; delete-and-re-add is not an edit path`,
    );
  }
});

test("the inline rate editor goes through the shared money input contract", () => {
  const tab = read("app/app/production/projects/[id]/tabs/CrewTab.tsx");
  assert.match(tab, /MONEY_INPUT_PROPS/);
  assert.match(
    tab,
    /parseMoney\(/,
    "a truncating parser on a cents column loses the cents silently",
  );
});

/* ------------------------------------------------------------------ *
 * 4. Booking wiring: the routes have to accept a crew row.
 * ------------------------------------------------------------------ */

test("the booking POST accepts a crew member, not only a person", () => {
  const route = read("app/api/production/projects/[id]/bookings/route.ts");
  assert.match(route, /body\.crewMemberId/, "the picker can only offer what the POST accepts");
  assert.match(
    route,
    /resolvePersonForCrewMember/,
    "a crew row with no Person must get one at lock time",
  );
  assert.match(
    route,
    /assertRelationTenant\(\s*prisma\.crewMember/,
    "a client-supplied crewMemberId reaching a write needs a tenant-scoped pre-flight",
  );
});

test("the picker offers unlinked crew rows and says which row it offered", () => {
  const route = read("app/api/production/people/picker/route.ts");
  assert.match(route, /findBookingCandidates/);
  const form = read("app/app/production/projects/[id]/tabs/bookings/BookPersonForm.tsx");
  assert.match(form, /crewMemberId/, "the form has to send the crew row the producer picked");
});

test("the conflict check has a crew-side path", () => {
  const route = read("app/api/production/people/[id]/conflicts/route.ts");
  assert.match(route, /findCrewMemberConflicts/);
  const warning = read(
    "app/app/production/projects/[id]/tabs/bookings/BookingConflictWarning.tsx",
  );
  assert.match(
    warning,
    /crewMemberId/,
    "a crew row with no Person would otherwise report no conflicts while held",
  );
});

/* ------------------------------------------------------------------ *
 * 5. Holds on a hand-added crew member.
 * ------------------------------------------------------------------ */

test("the holds page never offers a person's name as a resource id", () => {
  const page = read("app/app/production/projects/[id]/pre-pro/holds/page.tsx");
  assert.doesNotMatch(
    page,
    /crewMemberId\s*\?\?\s*row\.name/,
    "a name in an id field fails zod validation as a generic cuid complaint",
  );
});

test("the hold API resolves a directory record from the project crew row", () => {
  const route = read("app/api/pre-pro/holds/route.ts");
  assert.match(
    route,
    /projectCrewId/,
    "the page offers hand-added crew rows; the API has to accept one",
  );
  assert.match(
    route,
    /resolveCrewMemberForProjectCrew/,
    "a row with no CrewMember needs one minted and linked at hold time",
  );
  const form = read("components/admin/PrePoPlaceHoldForm.tsx");
  assert.match(
    form,
    /projectCrewId/,
    "the API can only resolve the row the form actually sends",
  );
});

/* ------------------------------------------------------------------ *
 * 6. The database proof. Everything above is wiring; this is behaviour.
 * ------------------------------------------------------------------ */

test("a crew member with no Person is searchable, bookable, and conflict-checked", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error(
        "the crew-bookable proof could not start a database. It is the only " +
          "case that exercises the unlinked-crew path end to end; do not skip it in CI.",
      );
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { resolvePersonForCrewMember, resolveCrewMemberForProjectCrew } =
      await import("../../lib/people/crew-person-link");
    const { findBookingCandidates } = await import("../../lib/people/booking-candidates");
    const { findCrewMemberConflicts } = await import("../../lib/people/crew-conflicts");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "crew-book", name: "Crew Book" },
    });
    const other = await prismaUnsafe.tenant.create({
      data: { slug: "crew-book-b", name: "Crew Book B" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    // The shape the live directory is full of: a real crew row, no Person.
    const unlinked = await prismaUnsafe.crewMember.create({
      data: {
        tenantId: tenant.id,
        name: "Rosa Delgado",
        role: "Gaffer",
        email: "rosa@example.com",
      },
    });
    assert.equal(unlinked.personId, null);

    // (a) The picker offers her.
    const candidates = await asTenant(() =>
      findBookingCandidates({ q: "Rosa", role: "any", scope: "bookable", tenantId: tenant.id }),
    );
    const offered = candidates.find((c) => c.bookableAs.crew?.id === unlinked.id);
    assert.ok(offered, "an active crew row must reach the booking picker");
    assert.equal(offered!.personId, null, "the picker must not invent a Person id");
    assert.equal(offered!.displayName, "Rosa Delgado");

    // (b) Booking her mints and links the Person.
    const link = await asTenant(() =>
      resolvePersonForCrewMember(unlinked.id, tenant.id),
    );
    assert.ok(link, "the crew row must resolve to a Person");
    assert.equal(link!.outcome, "created");
    const relinked = await prismaUnsafe.crewMember.findUniqueOrThrow({
      where: { id: unlinked.id },
    });
    assert.equal(relinked.personId, link!.personId, "the link has to be written back");

    // Idempotent: the second booking reuses the same Person.
    const again = await asTenant(() =>
      resolvePersonForCrewMember(unlinked.id, tenant.id),
    );
    assert.equal(again!.outcome, "already_linked");
    assert.equal(again!.personId, link!.personId);

    // Cross-tenant crew ids resolve to nothing.
    assert.equal(
      await withTenant({ tenantId: other.id }, () =>
        resolvePersonForCrewMember(unlinked.id, other.id),
      ),
      null,
      "another tenant's crew id must never mint a Person here",
    );

    // (c) A hold stored against the crew row is visible to the crew-side check.
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Spot" },
    });
    await prismaUnsafe.hold.create({
      data: {
        tenantId: tenant.id,
        projectId: project.id,
        resourceType: "PERSON",
        resourceId: unlinked.id,
        status: "pending",
        startDate: new Date("2026-09-01T00:00:00.000Z"),
        endDate: new Date("2026-09-03T00:00:00.000Z"),
      },
    });
    const conflicts = await asTenant(() =>
      findCrewMemberConflicts(unlinked.id, {
        startsAt: new Date("2026-09-02T00:00:00.000Z"),
        endsAt: new Date("2026-09-02T23:59:59.999Z"),
      }),
    );
    assert.equal(
      conflicts.length,
      1,
      "a hold on the crew row must surface, or the form says 'no conflicts' on a held crew member",
    );
    assert.equal(conflicts[0].source, "hold");

    // (d) A hand-added project crew row can be held.
    const handAdded = await prismaUnsafe.projectCrew.create({
      data: {
        tenantId: tenant.id,
        projectId: project.id,
        name: "Marcus Webb",
        role: "Key Grip",
      },
    });
    assert.equal(handAdded.crewMemberId, null);
    const directoryRow = await asTenant(() =>
      resolveCrewMemberForProjectCrew(handAdded.id, tenant.id),
    );
    assert.ok(directoryRow, "a hand-added crew row must resolve to something a hold can point at");
    const rehomed = await prismaUnsafe.projectCrew.findUniqueOrThrow({
      where: { id: handAdded.id },
    });
    assert.equal(
      rehomed.crewMemberId,
      directoryRow!.crewMemberId,
      "the project row has to be linked back or the next hold repeats the work",
    );
    const created = await prismaUnsafe.crewMember.findUniqueOrThrow({
      where: { id: directoryRow!.crewMemberId },
    });
    assert.equal(created.name, "Marcus Webb");
    assert.equal(created.role, "Key Grip");
    assert.equal(created.tenantId, tenant.id);

    // The scoped client sees exactly what it should, and nothing of tenant B.
    const visible = await asTenant(() => prisma.crewMember.findMany({ select: { id: true } }));
    assert.equal(visible.length, 2);
  } finally {
    await db.stop();
  }
});
