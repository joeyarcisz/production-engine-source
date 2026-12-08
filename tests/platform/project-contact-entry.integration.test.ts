/**
 * Linking a contact while creating a project.
 *
 * Project.contactId points at a Contact row. The People directory is Person
 * rows, and a Person only gets a Contact projection once someone gives them a
 * client role. The New Project form used to be handed every Contact as a
 * server prop and filter it in the browser, so:
 *
 *   - a person who is in the directory but has no Contact row was unfindable,
 *     with no way to add one without leaving the form;
 *   - there was no way to enter a brand-new contact inline;
 *   - the whole contact table shipped to the client on every page load.
 *
 * resolveProjectContactId turns any of the three entry paths (an existing
 * Contact, a Person who needs a Contact projection, a brand-new person) into
 * one Contact id, inside the caller's transaction, refusing anything outside
 * the tenant.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = process.cwd();

test("projectCreateSchema carries the contact entry paths and allows only one", async () => {
  const { projectCreateSchema } = await import("../../lib/validations");

  const person = projectCreateSchema.safeParse({
    title: "Northstar launch",
    contactPersonId: "person-1",
  });
  assert.equal(person.success, true, "contactPersonId must survive validation");
  assert.equal(
    (person.data as { contactPersonId?: string }).contactPersonId,
    "person-1",
    "and must not be silently dropped on the way to the route",
  );

  const created = projectCreateSchema.safeParse({
    title: "Northstar launch",
    newContact: { name: "Dana Reyes", company: "Northstar Labs" },
  });
  assert.equal(created.success, true, "an inline new contact must survive validation");
  assert.equal(
    (created.data as { newContact?: { name: string } }).newContact?.name,
    "Dana Reyes",
  );

  const nameless = projectCreateSchema.safeParse({
    title: "Northstar launch",
    newContact: { name: "   " },
  });
  assert.equal(nameless.success, false, "a blank inline contact name is not a contact");

  const both = projectCreateSchema.safeParse({
    title: "Northstar launch",
    contactId: "contact-1",
    newContact: { name: "Dana Reyes" },
  });
  assert.equal(
    both.success,
    false,
    "picking an existing contact and typing a new one at once is ambiguous",
  );
});

test("the New Project form asks the server, states what is required, and folds the rest away", () => {
  const form = readFileSync(
    path.join(ROOT, "app/app/production/projects/new/NewProjectForm.tsx"),
    "utf8",
  );

  assert.doesNotMatch(
    form,
    /contacts: ContactOption\[\]/,
    "the form must not take the whole contact table as a prop and filter it client-side",
  );
  assert.match(form, /ProjectContactSearchField/, "it searches the server instead");

  assert.match(
    form,
    /<form[^>]*\snoValidate/,
    "without noValidate an empty title fails through a native browser tooltip " +
      "that no screen reader announces and no test can read",
  );
  assert.match(form, /titleError/, "the title failure must be inline state");
  assert.match(form, /role="alert"/, "and announced");
  assert.match(
    form,
    /Only the title is required/,
    "a producer facing twenty fields must be told which one is required",
  );
  assert.match(
    form,
    /<details/,
    "the optional fields belong behind a disclosure, not in the way",
  );

  const page = readFileSync(
    path.join(ROOT, "app/app/production/projects/new/page.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    page,
    /prisma\.contact\.findMany/,
    "the page must stop shipping every contact to the browser",
  );

  const route = readFileSync(
    path.join(ROOT, "app/api/production/projects/route.ts"),
    "utf8",
  );
  assert.match(
    route,
    /projectCreateSchema/,
    "projectWriteSchema silently drops contactPersonId and newContact",
  );
  assert.match(route, /createProject\(/, "the route creates through the shared project service");
  const service = readFileSync(path.join(ROOT, "lib/services/projects.ts"), "utf8");
  assert.match(service, /resolveProjectContactId/, "and the service resolves the contact entry paths");

  const options = readFileSync(
    path.join(ROOT, "app/api/production/project-contact-options/route.ts"),
    "utf8",
  );
  assert.match(options, /withTenantRoute/, "the search route must enter the tenant scope");
  assert.match(options, /requireAdminUser|authorizeRequest/);
});

test("a contact can be linked, projected, or created while a project is created", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { resolveProjectContactId, ProjectContactNotFoundError } = await import(
      "../../lib/project-contact-entry"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "project-contact-a", name: "Project Contact A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "project-contact-b", name: "Project Contact B" },
    });
    const asA = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantB.id }, fn);

    await t.test(
      "a directory person with no Contact row gets one, and the project links to it",
      async () => {
        const person = await asA(() =>
          prisma.person.create({
            data: {
              tenantId: tenantA.id,
              displayName: "Dana Reyes",
              primaryEmail: "dana@example.com",
              phoneMobile: "555-0100",
            },
          }),
        );

        const resolved = await asA(() =>
          resolveProjectContactId(prisma, {
            tenantId: tenantA.id,
            contactPersonId: person.id,
          }),
        );

        assert.ok(resolved.contactId, "the person must resolve to a linkable contact");
        const contact = await prismaUnsafe.contact.findUnique({
          where: { id: resolved.contactId! },
        });
        assert.equal(contact?.personId, person.id, "the projection stays on the person");
        assert.equal(contact?.tenantId, tenantA.id);
        assert.equal(contact?.name, "Dana Reyes");
        assert.equal(contact?.email, "dana@example.com");
        assert.equal(resolved.createdContact?.kind, "client_projection");
      },
    );

    await t.test("a person who already has a Contact reuses it", async () => {
      const person = await asA(() =>
        prisma.person.create({
          data: { tenantId: tenantA.id, displayName: "Priya Shah" },
        }),
      );
      const existing = await asA(() =>
        prisma.contact.create({
          data: { tenantId: tenantA.id, personId: person.id, name: "Priya Shah" },
        }),
      );

      const resolved = await asA(() =>
        resolveProjectContactId(prisma, {
          tenantId: tenantA.id,
          contactPersonId: person.id,
        }),
      );
      assert.equal(resolved.contactId, existing.id);
      assert.equal(resolved.createdContact, null, "no duplicate projection");
      assert.equal(
        await prismaUnsafe.contact.count({ where: { personId: person.id } }),
        1,
      );
    });

    await t.test("a brand-new contact creates the person and the projection", async () => {
      const resolved = await asA(() =>
        resolveProjectContactId(prisma, {
          tenantId: tenantA.id,
          newContact: {
            name: "Sam Okafor",
            company: "Orbit Agency",
            email: "sam@orbit.example",
            phone: "555-0111",
          },
        }),
      );
      assert.ok(resolved.contactId);
      const contact = await prismaUnsafe.contact.findUnique({
        where: { id: resolved.contactId! },
        include: { person: true },
      });
      assert.equal(contact?.company, "Orbit Agency");
      assert.equal(contact?.person?.displayName, "Sam Okafor");
      assert.equal(contact?.person?.primaryEmail, "sam@orbit.example");
      assert.equal(resolved.createdContact?.kind, "new_person");
    });

    await t.test("nothing supplied resolves to no contact, not an error", async () => {
      const resolved = await asA(() =>
        resolveProjectContactId(prisma, { tenantId: tenantA.id }),
      );
      assert.deepEqual(resolved, { contactId: null, createdContact: null });
    });

    await t.test("a foreign tenant's person cannot be linked", async () => {
      const foreign = await asB(() =>
        prisma.person.create({
          data: { tenantId: tenantB.id, displayName: "Other Tenant Person" },
        }),
      );

      await assert.rejects(
        () =>
          asA(() =>
            resolveProjectContactId(prisma, {
              tenantId: tenantA.id,
              contactPersonId: foreign.id,
            }),
          ),
        ProjectContactNotFoundError,
        "a client-supplied personId must be checked inside the caller's tenant",
      );
      assert.equal(
        await prismaUnsafe.contact.count({ where: { personId: foreign.id } }),
        0,
        "and must not mint a contact for the victim's person",
      );
    });

    await t.test("a foreign tenant's contact cannot be linked", async () => {
      const foreignContact = await asB(() =>
        prisma.contact.create({
          data: { tenantId: tenantB.id, name: "Other Tenant Contact" },
        }),
      );
      await assert.rejects(
        () =>
          asA(() =>
            resolveProjectContactId(prisma, {
              tenantId: tenantA.id,
              contactId: foreignContact.id,
            }),
          ),
        ProjectContactNotFoundError,
      );
    });
  } finally {
    await db.stop();
  }
});
