import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const CONCURRENT_INVOICES = 8;

function realPostgresUrl(): string {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ??
    process.env.TEST_DATABASE_URL;
  assert.ok(
    url && !/connection_limit=1\b/.test(url),
    "client invoice numbering requires TEST_CONCURRENCY_DATABASE_URL or TEST_DATABASE_URL for a real multi-connection Postgres",
  );
  return url;
}

test("parallel invoice creates allocate one gap-free tenant-local sequence", async () => {
  const url = realPostgresUrl();
  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      POSTGRES_PRISMA_URL: url,
      POSTGRES_URL_NON_POOLING: url,
    },
    stdio: "pipe",
  });

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { generateClientInvoiceNumberInTx } = await import("../../lib/client-invoice");
  const { deleteTenant } = await import("../../scripts/delete-tenant");
  const suffix = Date.now().toString(36);
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug: `invoice-number-${suffix}`, name: "Invoice number proof" },
  });
  const neighbour = await prismaUnsafe.tenant.create({
    data: { slug: `invoice-number-neighbour-${suffix}`, name: "Invoice number neighbour" },
  });

  const seed = async (tenantId: string, label: string) => {
    const client = await prismaUnsafe.client.create({
      data: { tenantId, name: `${label} client` },
    });
    const contact = await prismaUnsafe.contact.create({
      data: { tenantId, clientId: client.id, name: `${label} contact` },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId, clientId: client.id, contactId: contact.id, name: `${label} project` },
    });
    return { contactId: contact.id, projectId: project.id };
  };

  try {
    const a = await seed(tenant.id, "A");
    const b = await seed(neighbour.id, "B");
    await prismaUnsafe.clientInvoice.create({
      data: {
        tenantId: neighbour.id,
        number: "NFP-INV-999999",
        projectId: b.projectId,
        contactId: b.contactId,
        subtotalCents: 100,
        totalCents: 100,
      },
    });
    const createOne = (tenantId: string, relation: typeof a) =>
      withTenant({ tenantId }, () =>
        prisma.$transaction(async (tx) => {
          const number = await generateClientInvoiceNumberInTx(tx, tenantId, "NFP");
          return tx.clientInvoice.create({
            data: {
              tenantId,
              number,
              projectId: relation.projectId,
              contactId: relation.contactId,
              subtotalCents: 100,
              totalCents: 100,
            },
            select: { number: true },
          });
        }),
      );

    const rows = await Promise.all(
      Array.from({ length: CONCURRENT_INVOICES }, () => createOne(tenant.id, a)),
    );
    const numbers = rows.map((row) => row.number).sort();
    assert.equal(new Set(numbers).size, CONCURRENT_INVOICES);
    assert.deepEqual(
      numbers,
      Array.from(
        { length: CONCURRENT_INVOICES },
        (_, index) => `NFP-INV-${String(index + 1).padStart(6, "0")}`,
      ),
    );

    const neighbourFirst = await createOne(neighbour.id, b);
    assert.equal(neighbourFirst.number, "NFP-INV-1000000");
  } finally {
    await deleteTenant(tenant.id);
    await deleteTenant(neighbour.id);
    await prismaUnsafe.$disconnect();
  }
});
