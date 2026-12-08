/**
 * Prisma rows to /api/v1 shapes, through an explicit allowlist.
 *
 * Each resource has a `select` that reads only the columns its public shape
 * needs, and a serializer that names every output key. Money, crew paperwork,
 * personal contact details, private notes and private blob addresses are
 * never selected, so they cannot reach a response by accident (spec FR-005).
 * The schemas in lib/api-v1/schemas.ts are the contract these return.
 */
import type { Prisma } from "@prisma/client";
import { isReviewLinkContentType, parseReviewExternalLink } from "@/lib/review-space";
import { shootDayDate, timestamp, utcDate } from "@/lib/api-v1/dates";
import type {
  ClientOut,
  ContactOut,
  CrewMemberOut,
  DeliverableOut,
  DeliverableVersionOut,
  ExternalLinkOut,
  LocationOut,
  MediaDriveOut,
  ProjectOut,
  ReviewNoteOut,
  ShootDayOut,
} from "@/lib/api-v1/schemas";

/* Projects ---------------------------------------------------------- */

export const projectSelect = {
  id: true,
  name: true,
  status: true,
  phase: true,
  clientId: true,
  contactId: true,
  description: true,
  agency: true,
  projectType: true,
  startDate: true,
  endDate: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProjectSelect;

export function serializeProject(row: Prisma.ProjectGetPayload<{ select: typeof projectSelect }>): ProjectOut {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    phase: row.phase,
    client_id: row.clientId,
    contact_id: row.contactId,
    description: row.description,
    agency: row.agency,
    project_type: row.projectType,
    start_date: utcDate(row.startDate),
    end_date: utcDate(row.endDate),
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* External links ---------------------------------------------------- */

export const externalLinkSelect = {
  id: true,
  projectId: true,
  deliverableId: true,
  provider: true,
  externalId: true,
  url: true,
  label: true,
  metadata: true,
  createdVia: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ExternalLinkSelect;

const CREATED_VIA = new Set(["app", "api", "partner"] as const);

export function serializeExternalLink(row: Prisma.ExternalLinkGetPayload<{ select: typeof externalLinkSelect }>): ExternalLinkOut {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : null;
  return {
    id: row.id,
    project_id: row.projectId,
    deliverable_id: row.deliverableId,
    provider: row.provider,
    external_id: row.externalId,
    url: row.url,
    label: row.label,
    metadata,
    created_via: CREATED_VIA.has(row.createdVia as "app") ? (row.createdVia as ExternalLinkOut["created_via"]) : "app",
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* Shoot days -------------------------------------------------------- */

export const shootDaySelect = {
  id: true,
  projectId: true,
  date: true,
  label: true,
  startTime: true,
  wrapTime: true,
  holdStatus: true,
  locationId: true,
  locationName: true,
  locationAddress: true,
  callSheet: { select: { id: true, status: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ScheduleDaySelect;

export function serializeShootDay(
  row: Prisma.ScheduleDayGetPayload<{ select: typeof shootDaySelect }>,
  timeZone: string,
): ShootDayOut {
  return {
    id: row.id,
    project_id: row.projectId,
    date: shootDayDate(row.date, timeZone),
    label: row.label,
    call_time: row.startTime,
    wrap_time: row.wrapTime,
    hold_status: row.holdStatus,
    time_zone: timeZone,
    location: { id: row.locationId, name: row.locationName, address: row.locationAddress },
    call_sheet: row.callSheet ? { id: row.callSheet.id, status: row.callSheet.status } : null,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* Deliverables ------------------------------------------------------ */

export const deliverableSelect = {
  id: true,
  projectId: true,
  title: true,
  description: true,
  format: true,
  duration: true,
  platform: true,
  status: true,
  dueDate: true,
  deliveredAt: true,
  externalUrl: true,
  clientVisible: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DeliverableSelect;

export function serializeDeliverable(row: Prisma.DeliverableGetPayload<{ select: typeof deliverableSelect }>): DeliverableOut {
  return {
    id: row.id,
    project_id: row.projectId,
    title: row.title,
    description: row.description,
    format: row.format,
    duration: row.duration,
    platform: row.platform,
    status: row.status,
    due_date: utcDate(row.dueDate),
    delivered_at: timestamp(row.deliveredAt),
    external_url: row.externalUrl,
    client_visible: row.clientVisible,
    sort_order: row.sortOrder,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* Versions and notes ------------------------------------------------ */

/**
 * blobUrl is selected only to describe a link cut. An uploaded file's blob
 * address is private and never leaves the server (the same rule as
 * lib/review-space-server.ts loadReview).
 */
export const deliverableVersionSelect = {
  id: true,
  deliverableId: true,
  versionNumber: true,
  fileName: true,
  blobUrl: true,
  contentType: true,
  durationMs: true,
  width: true,
  height: true,
  decision: true,
  decidedAt: true,
  createdAt: true,
} satisfies Prisma.DeliverableVersionSelect;

export function versionKind(contentType: string): "upload" | "link" {
  return isReviewLinkContentType(contentType) ? "link" : "upload";
}

export function serializeDeliverableVersion(
  row: Prisma.DeliverableVersionGetPayload<{ select: typeof deliverableVersionSelect }>,
): DeliverableVersionOut {
  const kind = versionKind(row.contentType);
  return {
    id: row.id,
    deliverable_id: row.deliverableId,
    version_number: row.versionNumber,
    kind,
    file_name: row.fileName,
    external_url: kind === "link" ? (parseReviewExternalLink(row.blobUrl)?.url ?? null) : null,
    duration_ms: row.durationMs,
    width: row.width,
    height: row.height,
    decision: row.decision,
    decided_at: timestamp(row.decidedAt),
    created_at: timestamp(row.createdAt),
  };
}

export const reviewNoteSelect = {
  id: true,
  deliverableVersionId: true,
  parentId: true,
  body: true,
  timeMs: true,
  endTimeMs: true,
  authorKind: true,
  authorName: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ReviewNoteSelect;

export function serializeReviewNote(row: Prisma.ReviewNoteGetPayload<{ select: typeof reviewNoteSelect }>): ReviewNoteOut {
  return {
    id: row.id,
    version_id: row.deliverableVersionId,
    parent_id: row.parentId,
    body: row.body,
    time_ms: row.timeMs,
    end_time_ms: row.endTimeMs,
    author_kind: row.authorKind,
    author_name: row.authorName,
    resolved_at: timestamp(row.resolvedAt),
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* Clients and contacts ---------------------------------------------- */

export const clientSelect = {
  id: true,
  name: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ClientSelect;

export function serializeClient(row: Prisma.ClientGetPayload<{ select: typeof clientSelect }>): ClientOut {
  return {
    id: row.id,
    name: row.name,
    is_default: row.isDefault,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/** Exactly the FR-005 list: never notes, billing address, QuickBooks ids, instagram, source files or the person link. */
export const contactSelect = {
  id: true,
  name: true,
  company: true,
  email: true,
  phone: true,
  role: true,
  clientId: true,
  stage: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ContactSelect;

export function serializeContact(row: Prisma.ContactGetPayload<{ select: typeof contactSelect }>): ContactOut {
  return {
    id: row.id,
    name: row.name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    role: row.role,
    client_id: row.clientId,
    stage: row.stage,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/* Locations, crew, media -------------------------------------------- */

/** Never the location's contact person, day rate or notes. */
export const locationSelect = {
  id: true,
  projectId: true,
  locationId: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  location: { select: { name: true, address: true, city: true, state: true, zip: true } },
} satisfies Prisma.ProjectLocationSelect;

export function serializeLocation(row: Prisma.ProjectLocationGetPayload<{ select: typeof locationSelect }>): LocationOut {
  return {
    id: row.id,
    project_id: row.projectId,
    location_id: row.locationId,
    name: row.location.name,
    address: row.location.address,
    city: row.location.city,
    state: row.location.state,
    zip: row.location.zip,
    role: row.role,
    status: row.status,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}

/** Name, role and booking status only: never rates, paperwork or contact details. */
export const crewMemberSelect = {
  id: true,
  name: true,
  role: true,
  bookingStatus: true,
  createdAt: true,
} satisfies Prisma.ProjectCrewSelect;

export function serializeCrewMember(row: Prisma.ProjectCrewGetPayload<{ select: typeof crewMemberSelect }>): CrewMemberOut {
  return { id: row.id, name: row.name, role: row.role, booking_status: row.bookingStatus };
}

/** Never the recipient, the shipping tracker or notes. */
export const mediaDriveSelect = {
  id: true,
  projectId: true,
  scheduleDayId: true,
  label: true,
  format: true,
  capacity: true,
  cameraSource: true,
  backupStatus: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MediaDriveSelect;

export function serializeMediaDrive(row: Prisma.MediaDriveGetPayload<{ select: typeof mediaDriveSelect }>): MediaDriveOut {
  return {
    id: row.id,
    project_id: row.projectId,
    shoot_day_id: row.scheduleDayId,
    label: row.label,
    format: row.format,
    capacity: row.capacity,
    camera_source: row.cameraSource,
    backup_status: row.backupStatus,
    created_at: timestamp(row.createdAt),
    updated_at: timestamp(row.updatedAt),
  };
}
