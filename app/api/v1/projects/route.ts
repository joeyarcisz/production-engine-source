import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { projectSelect, serializeProject } from "@/lib/api-v1/serialize";
import { dateField, projectOut, requireFound } from "@/lib/api-v1/writes";
import { createProject } from "@/lib/services/projects";

export const dynamic = "force-dynamic";

/** GET /api/v1/projects: newest first, never a deleted project. */
export const GET = apiV1Route("listProjects", async ({ query }) => {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.project.findMany({
    where: {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.updated_since ? { updatedAt: { gte: query.updated_since } } : {}),
      ...afterCursor(query.cursor ?? null),
    },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: projectSelect,
  });
  return page(rows, limit, serializeProject);
});

/** POST /api/v1/projects: a new project, through the app's project service. */
export const POST = apiV1Route("createProject", async ({ body, token, actor }) => {
  // Referenced ids, checked in this workspace before the write (FR-020). A
  // deleted contact cannot be linked, though the service's own check would
  // find it by id alone.
  const contactId = body.contact_id ?? null;
  const clientId = body.client_id;
  if (contactId) {
    requireFound(await prisma.contact.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } }), "contact", "contact_id");
  }
  if (clientId) {
    requireFound(await prisma.client.findFirst({ where: { id: clientId }, select: { id: true } }), "client", "client_id");
  }
  const project = await createProject({
    tenantId: token!.principal.tenantId,
    clientId,
    contact: { contactId },
    fields: {
      name: body.name,
      status: body.status ?? "pre_production",
      ...(body.phase !== undefined ? { phase: body.phase } : {}),
      description: body.description || null,
      agency: body.agency || null,
      projectType: body.project_type || null,
      startDate: dateField(body.start_date) ?? null,
      endDate: dateField(body.end_date) ?? null,
    },
    actor: actor!,
    source: "api",
  });
  return projectOut(project.id);
});
