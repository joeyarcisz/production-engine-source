import type { Prisma } from "@prisma/client";

type ContactFocusLockClient = Pick<Prisma.TransactionClient, "$queryRaw">;

export async function lockContactFocusPerson(
  client: ContactFocusLockClient,
  tenantId: string,
  personId: string,
): Promise<string> {
  const rows = await client.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Person"
    WHERE "id" = ${personId} AND "tenantId" = ${tenantId}
      AND "deletedAt" IS NULL
    FOR UPDATE
  `;
  if (rows[0]?.id !== personId) {
    throw new Error("Contact Focus Person lock failed");
  }
  return personId;
}
