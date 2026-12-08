import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  describeDocumentCreateError,
  documentCreateSchema,
} from "@/lib/document-create-input";
import { loadInvoiceDisplayStatuses } from "@/lib/client-invoice-document-status";
import type { Prisma } from "@prisma/client";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import { normalizeProductionDocumentData, validateProductionDocumentData } from "@/lib/production-document-data";
import { producerMissingFieldList, producerRequiredFieldErrors } from "@/lib/document-signer-fields";
import type { FieldSchema } from "@/lib/document-types";

function validInvoiceLines(formData: Record<string, unknown> | null | undefined) {
  const rows = formData?.lineItems;
  return (
    rows === undefined ||
    typeof rows === "string" ||
    (Array.isArray(rows) && rows.length > 0 && rows.every((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) return false;
      const line = row as Record<string, unknown>;
      return typeof line.description === "string" && line.description.trim().length > 0 && typeof line.amount === "number" && Number.isFinite(line.amount) && line.amount > 0;
    }))
  );
}

/**
 * How many documents the list returns. The four stats below it are read over
 * every document the filter matches; this is a list size, not an answer.
 */
const DOCUMENT_LIST_WINDOW = 500;

/** The document statuses that mean somebody still owes this document an action. */
const AWAITING_STATUSES = ["DRAFT", "SENT", "VIEWED"] as const;

/** The invoice lifecycle stages that mean the same thing. */
const AWAITING_INVOICE_STATUSES = ["draft", "sent", "viewed", "overdue"];

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const query = new URL(request.url).searchParams;
  const status = query.get("status");
  const projectId = query.get("projectId");
  const search = query.get("search")?.trim();
  const where: Prisma.DocumentWhereInput = {
    ...(status ? { status: status as never } : { status: { not: "CANCELLED" as const } }),
    ...(query.get("templateId") ? { templateId: query.get("templateId")! } : {}),
    ...(projectId === "standalone" ? { projectId: null } : projectId ? { projectId } : {}),
    ...(query.get("personId") ? { personId: query.get("personId")! } : {}),
    ...(search
      ? {
          OR: [
            { recipientName: { contains: search, mode: "insensitive" as const } },
            { recipientEmail: { contains: search, mode: "insensitive" as const } },
            { template: { name: { contains: search, mode: "insensitive" as const } } },
            { formData: { path: ["documentTitle"], string_contains: search, mode: "insensitive" as const } },
            { project: { name: { contains: search, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  if (search && jevSearchEnabled()) {
    const candidates = await prisma.document.findMany({
      where: { ...where, OR: undefined },
      select: { id: true, formData: true, template: { select: { name: true, description: true } }, project: { select: { name: true } } },
      orderBy: { createdAt: "desc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(search, candidates.map(row => {
      const title = row.formData && typeof row.formData === "object" && !Array.isArray(row.formData) ? row.formData.documentTitle : null;
      return { id: row.id, title: typeof title === "string" ? title : row.template.name, description: [row.template.description, row.project?.name].filter(Boolean).join(" ") };
    }));
    where.OR = [...(where.OR ?? []), { id: { in: ids } }];
  }
  const now = new Date();
  // The same UTC day the old `toISOString().slice(0, 10)` comparison used.
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const isInvoice = { template: { is: { slug: "client-invoice" } } };
  const notInvoice = { template: { is: { slug: { not: "client-invoice" } } } };

  const [documents, total, awaitingPlain, completedToday, overduePlain, invoiceRows] =
    await Promise.all([
      prisma.document.findMany({
        where,
        include: {
          template: true,
          project: { select: { id: true, name: true } },
          person: { select: { id: true, displayName: true, primaryEmail: true } },
          crewInvoices: { include: { crewMember: { select: { id: true, name: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: DOCUMENT_LIST_WINDOW,
      }),
      // The four tiles. They used to be counted from the five hundred rows
      // above, so a workspace with more documents than that was told the
      // filter matched exactly five hundred, and, worse, that nothing was
      // overdue, while the contract that had lapsed sat outside the window.
      // Every read below carries the caller's filter in an AND so it cannot
      // overwrite a status the query asked for.
      prisma.document.count({ where }),
      prisma.document.count({
        where: { AND: [where, notInvoice, { status: { in: [...AWAITING_STATUSES] } }] },
      }),
      prisma.document.count({
        where: { AND: [where, { completedAt: { gte: dayStart, lt: dayEnd } }] },
      }),
      prisma.document.count({
        where: {
          AND: [
            where,
            notInvoice,
            { expiresAt: { lt: now } },
            { status: { notIn: ["COMPLETED", "CANCELLED"] } },
          ],
        },
      }),
      // An invoice's standing is a comparison, not a column: paid lives in the
      // revenue ledger and the due date lives inside formData. So the invoices
      // need rows. Five narrow fields over the invoices alone, which is what
      // keeps this read from being the thing it replaced.
      prisma.document.findMany({
        where: { AND: [where, isInvoice] },
        select: {
          id: true,
          status: true,
          formData: true,
          template: { select: { slug: true } },
        },
      }),
    ]);

  // A client invoice has a billing lifecycle the document status cannot carry:
  // paid lives in the revenue ledger and overdue lives on the invoice's due
  // date. The list already renders this badge; nothing had ever sent it.
  //
  // Derived over every invoice the filter matches, not just the windowed ones,
  // because the tiles below need all of them. Every invoice in the list is in
  // here too, so the badge and the tiles read the same map.
  const invoiceStatuses = await loadInvoiceDisplayStatuses(invoiceRows, now);
  const rows = documents.map((document) => ({
    ...document,
    project: document.project ? { ...document.project, title: document.project.name } : null,
    invoiceDisplayStatus: invoiceStatuses.get(document.id) ?? null,
  }));

  // Awaiting and Overdue have to mean the same thing in these tiles as on the
  // badge in the row underneath. For an invoice that is its own lifecycle; for
  // everything else it is still the document's expiry, counted in SQL above.
  const invoiceDisplayStatuses = [...invoiceStatuses.values()];
  return NextResponse.json({
    documents: rows,
    stats: {
      total,
      awaiting:
        awaitingPlain +
        invoiceDisplayStatuses.filter((state) => AWAITING_INVOICE_STATUSES.includes(state)).length,
      completedToday,
      overdue:
        overduePlain + invoiceDisplayStatuses.filter((state) => state === "overdue").length,
    },
  });
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = documentCreateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: describeDocumentCreateError(parsed.error) }, { status: 400 });
  }
  const data = parsed.data;
  const template = await prisma.documentTemplate.findFirst({ where: { id: data.templateId } });
  if (!template) return NextResponse.json({ error: "Template not found" }, { status: 404 });
  const starter = getProductionDocumentTemplate(template.slug);
  if (starter) {
    const values = data.formData ?? {};
    const errors = validateProductionDocumentData(starter, values);
    if (Object.keys(errors).length) return NextResponse.json({ error: "Check the document fields before saving.", errors }, { status: 400 });
    data.formData = normalizeProductionDocumentData(starter, values);
  } else {
    // The template row is what the signer actually reads. A signing template
    // (the crew deal memo, the crew invoice) never runs through the starter
    // validator above, so without this a body with the producer's required
    // terms blank was stored, shared and signed. The creator form already
    // applies this rule in the browser; this makes it the server's too.
    const fieldSchema = (template.fieldSchema ?? { sections: [] }) as unknown as FieldSchema;
    const missing = producerRequiredFieldErrors(fieldSchema, data.formData ?? {});
    if (Object.keys(missing).length) {
      return NextResponse.json(
        { error: `Fill in ${producerMissingFieldList(fieldSchema, missing)} before saving this document.`, fieldErrors: missing },
        { status: 400 },
      );
    }
  }
  if (template.slug === "client-invoice" && (!data.projectId || !validInvoiceLines(data.formData))) {
    return NextResponse.json({ error: "Client invoices require a project and valid positive line items" }, { status: 400 });
  }
  if (data.projectId) {
    const project = await prisma.project.findFirst({ where: { id: data.projectId }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (data.personId) {
    const person = await prisma.person.findFirst({ where: { id: data.personId, deletedAt: null }, select: { id: true } });
    if (!person) return NextResponse.json({ error: "Person not found" }, { status: 404 });
  }
  let crewMember: { id: string } | null = null;
  if (data.crewMemberId) {
    crewMember = await prisma.crewMember.findFirst({ where: { id: data.crewMemberId }, select: { id: true } });
    if (!crewMember) return NextResponse.json({ error: "Crew member not found" }, { status: 404 });
  }
  // The roster line a crew document is for. Kept on the document so a signed
  // deal memo can book that exact line; before this the form sent it and the
  // route dropped it, so the signature could never find the row to advance.
  let projectCrewId: string | null = null;
  if (data.projectCrewId) {
    const line = await prisma.projectCrew.findFirst({
      where: { id: data.projectCrewId, ...(data.projectId ? { projectId: data.projectId } : {}) },
      select: { id: true },
    });
    if (!line) return NextResponse.json({ error: "Crew roster line not found on this project" }, { status: 404 });
    projectCrewId = line.id;
  }
  const document = await prisma.$transaction(async (tx) => {
    const created = await tx.document.create({
      data: {
        tenantId: auth.tenantId,
        templateId: template.id,
        projectId: data.projectId ?? null,
        personId: data.personId ?? null,
        projectCrewId,
        formData: data.formData ?? {},
        recipientName: data.recipientName ?? null,
        recipientEmail: data.recipientEmail?.toLowerCase() ?? null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      },
    });
    if (template.slug === "crew-invoice" && crewMember) {
      await tx.crewInvoice.create({
        data: { tenantId: auth.tenantId, documentId: created.id, crewMemberId: crewMember.id },
      });
    }
    return created;
  });
  return NextResponse.json(document, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
