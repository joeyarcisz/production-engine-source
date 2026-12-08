import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { notFound } from "@/lib/api-v1/errors";
import { contactSelect, serializeContact } from "@/lib/api-v1/serialize";

export const dynamic = "force-dynamic";

/** GET /api/v1/contacts/{id}: a deleted contact is not found. */
export const GET = apiV1Route("getContact", async ({ params }) => {
  const contact = await prisma.contact.findFirst({ where: { id: params.id, deletedAt: null }, select: contactSelect });
  if (!contact) throw notFound("contact");
  return serializeContact(contact);
});
