/**
 * Shared setup for the /api/v1 suites: an ephemeral database, two seeded
 * workspaces, tokens with chosen scopes, and a `call` that runs the real route
 * module for a path the way Next would (the registry names the file).
 *
 * Not a test file itself: the runner only picks up `*.test.ts`.
 */
import type { TestContext } from "node:test";
import path from "node:path";

import { startDatabase, type EphemeralDb } from "../helpers/ephemeral-db";

export type Seeded = Awaited<ReturnType<typeof seedWorkspace>>;

type Prisma = typeof import("../../../lib/prisma").prismaUnsafe;

export async function bootApiV1(t: TestContext) {
  const db: EphemeralDb | null = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the /api/v1 proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return null;
  }
  return apiV1Env(db);
}

/** The v1 test environment on a database that is already up and migrated. */
export async function apiV1Env(db: EphemeralDb) {
  process.env.API_V1_ENABLED = "1";
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  let modules;
  try {
    modules = await Promise.all([
      import("../../../lib/prisma"),
      import("../../../lib/tenant-context"),
      import("../../../lib/api-tokens"),
      import("../../../lib/api-v1/registry"),
    ]);
  } catch (error) {
    // A listening database keeps the process alive, so a failed import would hang the run.
    await db.stop();
    throw error;
  }
  const [{ prismaUnsafe }, { withTenant }, tokens, registry] = modules;

  async function makeToken(
    tenantId: string,
    userId: string,
    name: string,
    scopes: string[],
    expiresAt: Date | null = null,
  ) {
    return withTenant({ tenantId }, () => tokens.createApiToken({ userId, name, scopes, expiresAt }));
  }

  /** Runs the route module that serves `urlPath`, as Next would. */
  async function call(
    method: string,
    urlPath: string,
    options: {
      token?: string | null;
      query?: Record<string, string>;
      headers?: Record<string, string>;
      /** Sent as JSON. */
      body?: unknown;
      /** Sent as is, for malformed-body tests. */
      rawBody?: string;
    } = {},
  ) {
    const url = new URL(`http://localhost${urlPath}`);
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
    const match = registry.matchV1Route(method, url.pathname);
    if (!match) throw new Error(`no registry route for ${method} ${url.pathname}`);
    const file = path.join(process.cwd(), registry.routeFilePath(match.entry.path));
    const mod = (await import(file)) as Record<string, (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>>;
    const handler = mod[method];
    if (!handler) throw new Error(`${file} does not export ${method}`);
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    const payload = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    if (payload !== undefined) headers["Content-Type"] = "application/json";
    const res = await handler(new Request(url, { method, headers, body: payload }), { params: Promise.resolve(match.params) });
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are asserted field by field
    const body: any = text ? JSON.parse(text) : null;
    return { status: res.status, headers: res.headers, body };
  }

  /**
   * Empties every token's 10-second write burst (FR-010), so a suite that
   * makes more than 20 writes can keep going. write-burst.test.ts proves the
   * limit itself.
   */
  async function resetWriteBurst() {
    await prismaUnsafe.apiRateLimit.deleteMany({ where: { action: "api_v1_write" } });
  }

  return { db, prisma: prismaUnsafe, withTenant, tokens, registry, makeToken, call, resetWriteBurst };
}

/**
 * One workspace with a live record of every Phase A kind, plus a deleted
 * project and a deleted contact that must never answer.
 */
export async function seedWorkspace(prisma: Prisma, slug: string, timeZone = "America/Chicago") {
  const tenant = await prisma.tenant.create({ data: { slug, status: "ACTIVE", name: `Studio ${slug}` } });
  await prisma.tenantConfig.create({
    data: {
      tenantId: tenant.id,
      companyName: `Studio ${slug}`,
      homeMarket: "Austin",
      documentNumberPrefix: slug.toUpperCase().slice(0, 4),
      ianaTimezone: timeZone,
    },
  });
  const adminUserId = `${slug}-admin`;
  await prisma.membership.create({
    data: { tenantId: tenant.id, clerkUserId: adminUserId, email: `admin@${slug}.test`, role: "ADMIN" },
  });
  const client = await prisma.client.create({ data: { tenantId: tenant.id, name: `${slug} Foods`, notes: "private client note" } });
  const contact = await prisma.contact.create({
    data: {
      tenantId: tenant.id,
      clientId: client.id,
      name: `${slug} Contact`,
      company: `${slug} Foods`,
      email: `buyer@${slug}.test`,
      phone: "512-555-0100",
      role: "Brand manager",
      notes: "private contact note",
      instagram: "@private",
      billingStreet: "1 Private St",
      qbCustomerId: "qb-1",
    },
  });
  const deletedContact = await prisma.contact.create({
    data: { tenantId: tenant.id, clientId: client.id, name: `${slug} Gone Contact`, deletedAt: new Date() },
  });
  const project = await prisma.project.create({
    data: {
      tenantId: tenant.id,
      clientId: client.id,
      contactId: contact.id,
      name: `${slug} Spring Spot`,
      status: "pre_production",
      phase: "pre_pro",
      notes: "private project note",
      budgetLowCents: 1_000_000,
      budgetHighCents: 2_000_000,
      startDate: new Date("2026-11-02T00:00:00.000Z"),
      endDate: new Date("2026-11-04T00:00:00.000Z"),
    },
  });
  const deletedProject = await prisma.project.create({
    data: { tenantId: tenant.id, clientId: client.id, name: `${slug} Gone Project`, deletedAt: new Date() },
  });

  const location = await prisma.location.create({
    data: {
      tenantId: tenant.id,
      name: `${slug} Warehouse`,
      address: "100 Main St",
      city: "Austin",
      state: "TX",
      contactName: "Owner Person",
      contactPhone: "512-555-0199",
      contactEmail: "owner@location.test",
      dayRateCents: 150_000,
      notes: "private location note",
    },
  });
  const projectLocation = await prisma.projectLocation.create({
    data: { tenantId: tenant.id, projectId: project.id, locationId: location.id, role: "Main set", notes: "private" },
  });

  // Stored at noon UTC, the app's shoot-day convention.
  const shootDay = await prisma.scheduleDay.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      date: new Date("2026-10-15T12:00:00.000Z"),
      startTime: "07:00",
      wrapTime: "19:00",
      locationName: `${slug} Warehouse`,
      locationAddress: "100 Main St",
      locationId: location.id,
      holdStatus: "first_hold",
      label: "Day 1",
      notes: "private day note",
    },
  });
  const callSheet = await prisma.callSheet.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      shootDate: shootDay.date,
      callTime: "07:00",
      scheduleDayId: shootDay.id,
      status: "sent",
      hospitalPhone: "512-555-0111",
    },
  });
  await prisma.crewCall.create({
    data: { tenantId: tenant.id, callSheetId: callSheet.id, name: "Dana Gaffer", role: "Gaffer", callTime: "06:30", notes: "private" },
  });
  const deletedProjectDay = await prisma.scheduleDay.create({
    data: { tenantId: tenant.id, projectId: deletedProject.id, date: new Date("2026-10-20T12:00:00.000Z"), startTime: "08:00" },
  });

  const crew = await prisma.projectCrew.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      name: "Dana Gaffer",
      role: "Gaffer",
      bookingStatus: "booked",
      dayRateCents: 90_000,
      kitFeeCents: 10_000,
      contactPhone: "512-555-0123",
      mailingStreet: "9 Home Rd",
      emergencyContactName: "Kin",
      notes: "private crew note",
    },
  });

  const deliverable = await prisma.deliverable.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      title: `${slug} Hero :30`,
      status: "IN_REVIEW",
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      notes: "private deliverable note",
      clientVisible: true,
    },
  });
  const deletedProjectDeliverable = await prisma.deliverable.create({
    data: { tenantId: tenant.id, projectId: deletedProject.id, title: "Gone deliverable" },
  });
  const version = await prisma.deliverableVersion.create({
    data: {
      tenantId: tenant.id,
      deliverableId: deliverable.id,
      versionNumber: 1,
      fileName: "hero_v1.mp4",
      blobUrl: "https://private.blob.test/hero_v1.mp4",
      contentType: "video/mp4",
      uploadedByName: "Editor",
    },
  });
  const deletedProjectVersion = await prisma.deliverableVersion.create({
    data: {
      tenantId: tenant.id,
      deliverableId: deletedProjectDeliverable.id,
      versionNumber: 1,
      fileName: "gone.mp4",
      blobUrl: "https://private.blob.test/gone.mp4",
      contentType: "video/mp4",
      uploadedByName: "Editor",
    },
  });
  const clientNote = await prisma.reviewNote.create({
    data: { tenantId: tenant.id, deliverableVersionId: version.id, body: "Brighter logo", authorKind: "CLIENT", authorName: "Client Reviewer", timeMs: 1200 },
  });
  const internalNote = await prisma.reviewNote.create({
    data: { tenantId: tenant.id, deliverableVersionId: version.id, body: "INTERNAL ONLY", authorKind: "TEAM", authorName: "Producer", internal: true },
  });

  const drive = await prisma.mediaDrive.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      label: "A001",
      format: "SSD",
      capacity: "2TB",
      cameraSource: "A cam",
      scheduleDayId: shootDay.id,
      recipient: "Private Person",
      shippingTracker: "1Z999",
      notes: "private",
    },
  });

  const link = await prisma.externalLink.create({
    data: {
      tenantId: tenant.id,
      projectId: project.id,
      provider: "shade",
      externalId: `drive-${slug}`,
      url: `https://app.shade.test/${slug}`,
      label: "Shade drive",
      metadata: { folder: "selects" },
    },
  });
  const deletedProjectLink = await prisma.externalLink.create({
    data: {
      tenantId: tenant.id,
      projectId: deletedProject.id,
      provider: "shade",
      externalId: `gone-${slug}`,
      url: `https://app.shade.test/gone-${slug}`,
    },
  });

  return {
    tenant,
    adminUserId,
    client,
    contact,
    deletedContact,
    project,
    deletedProject,
    location,
    projectLocation,
    shootDay,
    deletedProjectDay,
    callSheet,
    crew,
    deliverable,
    deletedProjectDeliverable,
    version,
    deletedProjectVersion,
    clientNote,
    internalNote,
    drive,
    link,
    deletedProjectLink,
  };
}

/** Every scope a Phase B write needs. */
export const ALL_WRITE_SCOPES = ["projects:write", "deliverables:write", "links:write"];

/** Every scope a Phase A read needs. */
export const ALL_READ_SCOPES = [
  "projects:read",
  "schedule:read",
  "deliverables:read",
  "contacts:read",
  "crew:read",
  "locations:read",
  "media:read",
];

/**
 * A concrete URL for a registry path, filling `{id}` from the seeded rows.
 * `extra` adds ids the seed cannot make, such as a webhook endpoint, which
 * only answers to the token that created it through the API.
 */
export function concretePath(template: string, seeded: Seeded, extra: Record<string, string> = {}): string {
  const idFor: Record<string, string> = {
    ...extra,
    "/api/v1/projects/{id}": seeded.project.id,
    "/api/v1/shoot-days/{id}": seeded.shootDay.id,
    "/api/v1/deliverables/{id}": seeded.deliverable.id,
    "/api/v1/versions/{id}": seeded.version.id,
    "/api/v1/clients/{id}": seeded.client.id,
    "/api/v1/contacts/{id}": seeded.contact.id,
    "/api/v1/links/{id}": seeded.link.id,
  };
  for (const [prefix, id] of Object.entries(idFor)) {
    const head = prefix.replace("/{id}", "");
    if (template.startsWith(`${head}/{id}`)) return template.replace("{id}", id);
  }
  if (template.includes("{id}")) throw new Error(`no seeded id for ${template}`);
  return template;
}
