/**
 * Assigning an owner when opening a wrap issue or a collection note.
 *
 * WHAT WAS WRONG. Both POST routes wrote `ownerUser: { connect: { id } }`.
 * Neither OpenIssue nor CollectionNote has an `ownerUser` relation: each
 * carries a bare `ownerUserId` column, so Prisma rejected the unknown
 * argument and the request 500'd. Creating one WITHOUT an owner worked, which
 * is why it went unnoticed: the bad argument sat inside a conditional spread
 * that only ran when the form supplied an owner.
 *
 * The compiler could not see it either. TypeScript excess-property-checks an
 * object literal assigned directly, but NOT one produced by a spread, so
 * `...(x ? { ownerUser: … } : {})` type-checked clean against an input type
 * with no such key. That is the general trap worth remembering here: a write
 * payload assembled from spreads is unchecked, and only a real database call
 * proves it.
 *
 * PINNED HERE: the create succeeds with an owner and persists it, and the old
 * `ownerUser` shape is still rejected by Prisma, so reverting the fix fails
 * in this suite instead of in production.
 *
 * ── AND WHAT THE COLUMN MEANS ───────────────────────────────────────────────
 * Storing the owner correctly was only half of it. The column accepted free
 * text: the forms asked a producer to type an "Owner user ID (optional)",
 * which nobody knows, and the tables then rendered
 * `User ${ownerUserId.slice(0, 8)}`, a truncation that reads as anything only
 * over an opaque cuid, which nothing in the product ever put there. The guided
 * example seeded the literal string "example-producer", so a new workspace's
 * Owner column said "User example-" and taught that a field labelled "user ID"
 * wanted a name typed into it.
 *
 * Owner now means one thing: an ACTIVE member of this workspace, held as the
 * AuthUser id that Membership.clerkUserId and session.uid both carry. The
 * forms pick from that roster, the write routes refuse anything else, and the
 * tables resolve the id to that person's name. The column stays a bare String
 * on purpose: see lib/owner-user.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before, describe } from "node:test";

import type { Prisma } from "@prisma/client";
import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";
// Safe as a static import: lib/prisma is lazy and constructs no client on
// import, so this reaches the pure helper without needing a database.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import OwnerSelect from "../../components/admin/OwnerSelect";
import { isWorkspaceMember, ownerLabel } from "../../lib/owner-user";
import { withTenant } from "../../lib/tenant-context";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const OWNER_ROUTES = [
  "app/api/wrap/open-issues/route.ts",
  "app/api/wrap/collections/route.ts",
];

/* ── The routes themselves ───────────────────────────────────────────────────
 * The database tests below prove which payload shape Prisma accepts. They
 * cannot prove the ROUTES use it (they never load the route), so a revert
 * would leave them green. This is the assertion that fails on a revert.
 */
describe("the wrap routes assign an owner by column, not by connect", () => {
  for (const rel of OWNER_ROUTES) {
    test(rel, () => {
      const source = readFileSync(path.join(ROOT, rel), "utf8");
      assert.ok(
        /ownerUserId:\s*body\.ownerUserId/.test(source),
        `${rel} must set the ownerUserId column directly`,
      );
      assert.ok(
        !/ownerUser:\s*\{/.test(source),
        `${rel} writes \`ownerUser: {\`; there is no such relation on this ` +
          `model, so Prisma rejects the argument and the request 500s. Use ` +
          `\`ownerUserId\`.`,
      );
    });
  }
});

describe("wrap owner assignment", () => {
  let db: EphemeralDb | null = null;
  let prismaUnsafe: typeof import("../../lib/prisma").prismaUnsafe;
  let tenantId = "";
  let projectId = "";
  let otherTenantId = "";
  const MEMBER_ID = "authuser_member";
  const SUSPENDED_ID = "authuser_suspended";
  const OTHER_WORKSPACE_ID = "authuser_elsewhere";

  before(async () => {
    db = await startDatabase();
    if (!db) return;
    // Set before the first import of lib/prisma, the client reads the URL at
    // construction time.
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    ({ prismaUnsafe } = await import("../../lib/prisma"));

    const tenant = await prismaUnsafe.tenant.create({
      // Unique per run: the suite may point at a shared TEST_DATABASE_URL,
      // where a fixed slug would collide on the unique index.
      data: {
        slug: `wrap-owner-${Date.now()}`,
        name: "Wrap Owner Fixture",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    tenantId = tenant.id;
    const client = await prismaUnsafe.client.create({
      data: { tenantId, name: "Fixture Client" },
      select: { id: true },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId, name: "Fixture Project", clientId: client.id },
      select: { id: true },
    });
    projectId = project.id;

    // A second workspace with its own member, so "is this person on THIS
    // workspace" is a question with a wrong answer available.
    const otherTenant = await prismaUnsafe.tenant.create({
      data: {
        slug: `wrap-owner-other-${Date.now()}`,
        name: "Another Workspace",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    otherTenantId = otherTenant.id;

    await prismaUnsafe.membership.createMany({
      data: [
        {
          tenantId,
          clerkUserId: MEMBER_ID,
          email: "member@example.test",
          status: "ACTIVE",
        },
        {
          tenantId,
          clerkUserId: SUSPENDED_ID,
          email: "suspended@example.test",
          status: "SUSPENDED",
        },
        {
          tenantId: otherTenantId,
          clerkUserId: OTHER_WORKSPACE_ID,
          email: "elsewhere@example.test",
          status: "ACTIVE",
        },
      ],
    });
  });

  after(async () => {
    await db?.stop();
  });

  test("an open issue records the owner it was given", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const issue = await prismaUnsafe.openIssue.create({
      data: {
        tenantId,
        projectId,
        title: "Generator returned late",
        severity: "high",
        ownerUserId: "user_owner_1",
      },
      select: { id: true, ownerUserId: true },
    });
    assert.equal(issue.ownerUserId, "user_owner_1");

    // and the unowned path, which always worked, still does
    const unowned = await prismaUnsafe.openIssue.create({
      data: { tenantId, projectId, title: "No owner yet", severity: "low" },
      select: { ownerUserId: true },
    });
    assert.equal(unowned.ownerUserId, null);
  });

  test("a collection note records the owner it was given", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const note = await prismaUnsafe.collectionNote.create({
      data: {
        tenantId,
        projectId,
        stage: "aging_30",
        amountOutstandingCents: 125_00,
        note: "Chased by email",
        ownerUserId: "user_owner_2",
      },
      select: { id: true, ownerUserId: true },
    });
    assert.equal(note.ownerUserId, "user_owner_2");
  });


  test("only an active member of THIS workspace can own a row", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const inWorkspace = <T,>(fn: () => Promise<T>) =>
      withTenant({ tenantId }, fn);

    assert.equal(await inWorkspace(() => isWorkspaceMember(MEMBER_ID)), true);

    // Somebody else's workspace. This is the check that makes the column mean
    // what the label says: without it a hand-rolled request could hand a row
    // to an id from another tenant, and the table would then resolve and print
    // that person's name to a workspace they do not belong to.
    assert.equal(
      await inWorkspace(() => isWorkspaceMember(OTHER_WORKSPACE_ID)),
      false,
    );

    // Suspended is not active. The picker lists ACTIVE members, so accepting a
    // suspended one at the API would let the two disagree again.
    assert.equal(
      await inWorkspace(() => isWorkspaceMember(SUSPENDED_ID)),
      false,
    );

    // And the free text the old box collected names nobody at all.
    assert.equal(
      await inWorkspace(() => isWorkspaceMember("example-producer")),
      false,
    );
  });

  test("the old `ownerUser: { connect }` shape is rejected, not silently dropped", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    // The cast reproduces what the conditional spread used to smuggle past the
    // compiler. If a future edit reintroduces it, these rejections are what
    // catches it.
    await assert.rejects(
      () =>
        prismaUnsafe.openIssue.create({
          data: {
            tenantId,
            projectId,
            title: "Reverted shape",
            severity: "low",
            ownerUser: { connect: { id: "user_owner_1" } },
          } as unknown as Prisma.OpenIssueUncheckedCreateInput,
        }),
      /ownerUser/,
    );

    await assert.rejects(
      () =>
        prismaUnsafe.collectionNote.create({
          data: {
            tenantId,
            projectId,
            stage: "current",
            amountOutstandingCents: 100,
            note: "Reverted shape",
            ownerUser: { connect: { id: "user_owner_2" } },
          } as unknown as Prisma.CollectionNoteUncheckedCreateInput,
        }),
      /ownerUser/,
    );
  });
});

/* ── Owner means a member of this workspace ──────────────────────────────────
 * Source assertions, because the surfaces below are a form, four tables and a
 * seed: nothing a database test can reach. These are what fail if the
 * free-text box or the eight-character truncation comes back.
 */

/** Every route that accepts an ownerUserId from a client. */
const OWNER_WRITE_ROUTES = [
  "app/api/wrap/collections/route.ts",
  "app/api/wrap/collections/[id]/route.ts",
  "app/api/wrap/open-issues/route.ts",
  "app/api/wrap/open-issues/[id]/route.ts",
  "app/api/traffic/versions/route.ts",
  "app/api/traffic/versions/[id]/route.ts",
];

/** Every form that lets somebody set an owner. */
const OWNER_FORMS = [
  "components/admin/wrap/CollectionNoteForm.tsx",
  "components/admin/wrap/OpenIssueForm.tsx",
  "components/admin/traffic/VersionVariantForm.tsx",
];

/** Every surface that prints an owner. */
const OWNER_TABLES = [
  "app/app/wrap/collections/page.tsx",
  "app/app/wrap/issues/page.tsx",
  "app/app/production/projects/[id]/wrap/collections/page.tsx",
  "components/admin/wrap/WrapIssuesList.tsx",
];

function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("the owner is picked from the workspace, not typed", () => {
  for (const rel of OWNER_FORMS) {
    test(rel, () => {
      const source = read(rel);
      assert.ok(
        /<OwnerSelect\b/.test(source),
        `${rel} must offer the workspace's members. A free-text box collects ` +
          `names, because a producer does not know anyone's user id.`,
      );
      assert.ok(
        !/Owner user ID/i.test(source),
        `${rel} still asks for an "Owner user ID". That label is the defect: ` +
          `it names something the person filling the form cannot supply.`,
      );
    });
  }
});

describe("the write routes refuse an owner who is not a member", () => {
  for (const rel of OWNER_WRITE_ROUTES) {
    test(rel, () => {
      const source = read(rel);
      assert.ok(
        /isWorkspaceMember\s*\(/.test(source),
        `${rel} accepts ownerUserId from the request body without checking it ` +
          `names a member. The picker alone does not make Owner mean a ` +
          `member: Postgres still holds a free-form string, and a ` +
          `hand-rolled request would land whatever it liked.`,
      );
    });
  }
});

describe("the tables print a name, not eight characters of an id", () => {
  for (const rel of OWNER_TABLES) {
    test(rel, () => {
      const source = read(rel);
      assert.ok(
        /ownerLabel\s*\(/.test(source),
        `${rel} must resolve ownerUserId through ownerLabel so the column ` +
          `reads as the person's name.`,
      );
      // Anchored to the owner specifically: other columns truncate long text
      // legitimately, and this is not a ban on slice().
      assert.ok(
        !/ownerUserId(?:\?)?\.slice\(/.test(source),
        `${rel} truncates the owner id. Eight characters of a cuid is not a ` +
          `name, and eight characters of the free text this column used to ` +
          `collect is a word cut in half ("example-producer" printed as ` +
          `"User example-").`,
      );
    });
  }
});

test("an unresolved owner prints as stored, whole", () => {
  const names = new Map([["user_abc", "Morgan Ellis"]]);
  assert.equal(ownerLabel("user_abc", names), "Morgan Ellis");
  // The legacy rows: free text somebody typed before this was a picker. What
  // they typed is the only honest reading, and all of it beats a prefix.
  assert.equal(ownerLabel("example-producer", names), "example-producer");
  assert.equal(ownerLabel("Sam on accounts", names), "Sam on accounts");
});

test("an owner the picker does not list is carried, not quietly dropped", () => {
  // The roster arrives from /api/app/users in an effect, so this markup is the
  // state every edit form passes through before it lands: a stored value and
  // an empty list. A <select> whose value matches no option renders blank, and
  // saving that blank would erase whoever the row said was on it, a legacy
  // free-text owner destroyed by an edit that never touched the field.
  const html = renderToStaticMarkup(
    createElement(OwnerSelect, {
      value: "example-producer",
      onChange: () => undefined,
    }),
  );
  assert.match(
    html,
    /example-producer/,
    "the stored owner vanished from the control that is about to save it",
  );
});

test("an unassigned owner offers no phantom option", () => {
  const html = renderToStaticMarkup(
    createElement(OwnerSelect, { value: "", onChange: () => undefined }),
  );
  const options = html.match(/<option/g) ?? [];
  assert.equal(
    options.length,
    1,
    "an empty owner should offer exactly the unassigned choice",
  );
  assert.match(html, /Unassigned/);
});

test("the guided example seeds a real member, not a stand-in string", () => {
  const seed = read("lib/example-project-seed.ts");
  const ownerAssignments = [...seed.matchAll(/ownerUserId:\s*([^,}]+)/g)].map(
    (match) => match[1].trim(),
  );
  assert.ok(
    ownerAssignments.length > 0,
    "the example seeds no owner at all, so the Owner column demonstrates nothing",
  );
  for (const value of ownerAssignments) {
    assert.equal(
      value,
      "membership.clerkUserId",
      `the example seeds ownerUserId as ${value}. A literal string is what ` +
        `taught every new workspace to type a name into a field labelled ` +
        `"user ID", and the table read it back as "User example-".`,
    );
  }
});
