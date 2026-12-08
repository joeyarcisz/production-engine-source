import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { notFound } from "@/lib/api-v1/errors";
import { LIST_ORDER } from "@/lib/api-v1/pagination";
import { externalLinkSelect, projectSelect, serializeExternalLink, serializeProject } from "@/lib/api-v1/serialize";
import { requireWritableProject } from "@/lib/api-v1/lookups";
import { dateField, projectOut, requireFound } from "@/lib/api-v1/writes";
import { ServiceError } from "@/lib/services/common";
import { updateProject } from "@/lib/services/projects";
import { utcDate } from "@/lib/api-v1/dates";

export const dynamic = "force-dynamic";

const EMBEDDED_LINKS = 100;

/** GET /api/v1/projects/{id}: one live project, with up to 100 external links. */
export const GET = apiV1Route("getProject", async ({ params }) => {
  const project = await prisma.project.findFirst({ where: { id: params.id, deletedAt: null }, select: projectSelect });
  if (!project) throw notFound("project");
  const links = await prisma.externalLink.findMany({
    where: { projectId: project.id },
    orderBy: LIST_ORDER,
    take: EMBEDDED_LINKS,
    select: externalLinkSelect,
  });
  return { ...serializeProject(project), external_links: links.map(serializeExternalLink) };
});

/**
 * PATCH /api/v1/projects/{id}: the fields sent, through the app's project
 * service. A closed job is a 409, a deleted one a 404.
 */
export const PATCH = apiV1Route("updateProject", async ({ params, body, actor }) => {
  const projectId = await requireWritableProject(params.id);
  const contactId = body.contact_id;
  const clientId = body.client_id;
  await updateProject({
    projectId,
    actor: actor!,
    buildData: async (existing) => {
      // Referenced ids, checked in this workspace before the write (FR-020).
      // A deleted contact cannot be linked, though the service's own check
      // would find it by id alone.
      if (contactId) {
        requireFound(await prisma.contact.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } }), "contact", "contact_id");
      }
      if (clientId) {
        requireFound(await prisma.client.findFirst({ where: { id: clientId }, select: { id: true } }), "client", "client_id");
      }
      const start = body.start_date !== undefined ? body.start_date : utcDate(existing.startDate);
      const end = body.end_date !== undefined ? body.end_date : utcDate(existing.endDate);
      if (start && end && end < start) {
        throw new ServiceError("invalid", 422, "end_date cannot be before start_date.", body.end_date !== undefined ? "end_date" : "start_date");
      }
      const data: Record<string, unknown> = {};
      if (body.name !== undefined) data.name = body.name;
      if (body.status !== undefined) data.status = body.status;
      if (body.phase !== undefined) data.phase = body.phase;
      if (body.description !== undefined) data.description = body.description || null;
      if (body.agency !== undefined) data.agency = body.agency || null;
      if (body.project_type !== undefined) data.projectType = body.project_type || null;
      if (body.start_date !== undefined) data.startDate = dateField(body.start_date);
      if (body.end_date !== undefined) data.endDate = dateField(body.end_date);
      if (clientId !== undefined) data.clientId = clientId;
      if (contactId !== undefined) data.contactId = contactId;
      return data;
    },
  });
  return projectOut(projectId);
});
