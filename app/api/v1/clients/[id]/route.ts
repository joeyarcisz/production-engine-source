import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { notFound } from "@/lib/api-v1/errors";
import { clientSelect, serializeClient } from "@/lib/api-v1/serialize";

export const dynamic = "force-dynamic";

/** GET /api/v1/clients/{id}. */
export const GET = apiV1Route("getClient", async ({ params }) => {
  const client = await prisma.client.findFirst({ where: { id: params.id }, select: clientSelect });
  if (!client) throw notFound("client");
  return serializeClient(client);
});
