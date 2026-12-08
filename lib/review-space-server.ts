import type { DeliverableStatus, ReviewStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { generatePublicToken } from "./tokens";
import {
  emitDeliverableStatusChanged,
  emitDeliverableVersionCreated,
  emitReviewNoteCreated,
} from "./api-v1/webhook-payloads";
import { resolveReviewLinkByToken } from "./public-tokens";
import {
  hashReviewPassphrase,
  isReviewLinkContentType,
  notesToCarryForward,
  parseReviewExternalLink,
  REVIEW_LINK_CONTENT_TYPE,
  reviewLinkState,
  type ReviewNoteInput,
} from "./review-space";

/**
 * The scoped side of the review space: every export here assumes it already
 * runs inside a tenant scope (the caller wraps in withTenantRoute/withTenant),
 * except resolveReviewLink, which does the exact-token crossing the way
 * lib/public-tokens.ts does and hands back only the tenantId so the caller
 * can enter that scope before touching anything else.
 */

type ReviewSpaceErrorCode = "not_found" | "bad_parent" | "stale_version" | "bad_link" | "decided";

export class ReviewSpaceError extends Error {
  code: ReviewSpaceErrorCode;
  constructor(code: ReviewSpaceErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = "ReviewSpaceError";
  }
}

/* ------------------------------------------------------------------ */
/* Versions                                                            */
/* ------------------------------------------------------------------ */

export interface CreateVersionInput {
  deliverableId: string;
  fileName: string;
  blobUrl: string;
  contentType: string;
  sizeBytes: number | null;
  durationMs: number | null;
  frameRate: number;
  width: number | null;
  height: number | null;
  uploadedByUserId: string | null;
  uploadedByName: string;
}

async function createVersionOnce(input: CreateVersionInput) {
  const { tenantId } = requireTenant();
  return prisma.$transaction(async (tx) => {
    const last = await tx.deliverableVersion.findFirst({
      where: { deliverableId: input.deliverableId },
      orderBy: { versionNumber: "desc" },
      select: { id: true, versionNumber: true },
    });
    const versionNumber = (last?.versionNumber ?? 0) + 1;

    const version = await tx.deliverableVersion.create({
      data: {
        tenantId,
        deliverableId: input.deliverableId,
        versionNumber,
        fileName: input.fileName,
        blobUrl: input.blobUrl,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        durationMs: input.durationMs,
        frameRate: input.frameRate,
        width: input.width,
        height: input.height,
        uploadedByUserId: input.uploadedByUserId,
        uploadedByName: input.uploadedByName,
      },
    });

    if (last) {
      const previousNotes = await tx.reviewNote.findMany({
        where: { deliverableVersionId: last.id },
        select: {
          id: true,
          parentId: true,
          resolvedAt: true,
          timeMs: true,
          endTimeMs: true,
          body: true,
          annotation: true,
          authorKind: true,
          authorName: true,
          internal: true,
        },
      });
      const carried = notesToCarryForward(previousNotes, input.durationMs);
      for (const note of carried) {
        await tx.reviewNote.create({
          data: {
            tenantId,
            deliverableVersionId: version.id,
            carriedFromNoteId: note.carriedFromNoteId,
            timeMs: note.timeMs,
            endTimeMs: note.endTimeMs,
            body: note.body,
            authorKind: note.authorKind,
            authorName: note.authorName,
            internal: note.internal,
          },
        });
      }
    }

    // IN_REVIEW is the only member that means "someone needs to look at this
    // again"; a new upload always reopens review even if the last decision
    // was APPROVED or REVISION.
    const before = await tx.deliverable.findFirst({
      where: { id: input.deliverableId },
      select: { status: true },
    });
    await tx.deliverable.update({
      where: { id: input.deliverableId },
      data: { status: "IN_REVIEW" },
    });

    // Webhooks in the same transaction: the new cut, and the status move
    // when review was not already open. Carried-forward notes are copies,
    // not new notes, so they announce nothing.
    await emitDeliverableVersionCreated(tx, version.id);
    if (before) await emitDeliverableStatusChanged(tx, input.deliverableId, before.status, "IN_REVIEW");

    return version;
  });
}

/** Retries once on a (tenantId, deliverableId, versionNumber) race. */
export async function createVersion(input: CreateVersionInput) {
  try {
    return await createVersionOnce(input);
  } catch (err) {
    if (isUniqueViolation(err)) {
      return createVersionOnce(input);
    }
    throw err;
  }
}

/**
 * Adds a cut that lives on Vimeo, YouTube or another https page. The link is
 * parsed again here so no caller can store one the page would not frame.
 */
export async function createLinkVersion(input: {
  deliverableId: string;
  url: string;
  uploadedByUserId: string | null;
  uploadedByName: string;
  /** What to call the cut. The app leaves it out and gets the link's host name. */
  fileName?: string;
}) {
  const cut = parseReviewExternalLink(input.url);
  if (!cut) throw new ReviewSpaceError("bad_link", "Paste an https link to the cut.");
  return createVersion({
    deliverableId: input.deliverableId,
    fileName: input.fileName?.trim() || new URL(cut.url).hostname,
    blobUrl: cut.url,
    contentType: REVIEW_LINK_CONTENT_TYPE,
    sizeBytes: null,
    durationMs: null,
    frameRate: 24,
    width: null,
    height: null,
    uploadedByUserId: input.uploadedByUserId,
    uploadedByName: input.uploadedByName,
  });
}

function isUniqueViolation(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "P2002",
  );
}

/* ------------------------------------------------------------------ */
/* Loading a review                                                    */
/* ------------------------------------------------------------------ */

export async function loadReview(deliverableId: string, opts: { includeInternal: boolean }) {
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId },
    select: { id: true, title: true, status: true, projectId: true },
  });
  if (!deliverable) throw new ReviewSpaceError("not_found", "Deliverable not found.");

  const versionRows = await prisma.deliverableVersion.findMany({
    where: { deliverableId },
    orderBy: { versionNumber: "desc" },
    select: {
      id: true,
      versionNumber: true,
      fileName: true,
      contentType: true,
      sizeBytes: true,
      durationMs: true,
      frameRate: true,
      width: true,
      height: true,
      uploadedByUserId: true,
      uploadedByName: true,
      decision: true,
      decidedByName: true,
      decidedAt: true,
      createdAt: true,
      blobUrl: true,
    },
  });
  // blobUrl is read only to describe a link cut. An uploaded file's blob
  // address is private and never leaves the server: it is streamed through
  // the content routes instead.
  const versions = versionRows.map(({ blobUrl, ...listedCut }) => ({
    ...listedCut,
    external: isReviewLinkContentType(listedCut.contentType) ? parseReviewExternalLink(blobUrl) : null,
  }));

  const allNotes = await prisma.reviewNote.findMany({
    where: { deliverableVersionId: { in: versions.map((v) => v.id) } },
    orderBy: { createdAt: "asc" },
  });

  const visible = opts.includeInternal ? allNotes : allNotes.filter((n) => !n.internal);
  const visibleIds = new Set(visible.map((n) => n.id));

  const byId = new Map<string, ReturnType<typeof toNoteShape> & { replies: unknown[] }>();
  const notes: Record<string, unknown[]> = {};

  for (const version of versions) notes[version.id] = [];

  for (const note of visible) {
    if (note.parentId) continue;
    const shaped = { ...toNoteShape(note), replies: [] as unknown[] };
    byId.set(note.id, shaped);
    notes[note.deliverableVersionId]?.push(shaped);
  }
  for (const note of visible) {
    if (!note.parentId) continue;
    // A reply whose parent was dropped (internal, filtered out) has no home.
    if (!visibleIds.has(note.parentId)) continue;
    const parent = byId.get(note.parentId);
    if (parent) parent.replies.push(toNoteShape(note));
  }

  return {
    deliverable: {
      id: deliverable.id,
      title: deliverable.title,
      status: deliverable.status,
      projectId: deliverable.projectId,
    },
    versions,
    notes,
  };
}

function toNoteShape(note: {
  id: string;
  parentId: string | null;
  deliverableVersionId: string;
  timeMs: number | null;
  endTimeMs: number | null;
  body: string;
  annotation: unknown;
  authorKind: string;
  authorName: string;
  authorUserId: string | null;
  reviewLinkId: string | null;
  internal: boolean;
  resolvedAt: Date | null;
  resolvedByName: string | null;
  carriedFromNoteId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: note.id,
    parentId: note.parentId,
    deliverableVersionId: note.deliverableVersionId,
    timeMs: note.timeMs,
    endTimeMs: note.endTimeMs,
    body: note.body,
    annotation: note.annotation,
    authorKind: note.authorKind,
    authorName: note.authorName,
    authorUserId: note.authorUserId,
    reviewLinkId: note.reviewLinkId,
    internal: note.internal,
    resolvedAt: note.resolvedAt,
    resolvedByName: note.resolvedByName,
    carriedFromNoteId: note.carriedFromNoteId,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export async function addNote(
  versionId: string,
  parsed: ReviewNoteInput,
  author: { kind: "TEAM" | "CLIENT"; name: string; userId?: string | null; reviewLinkId?: string | null },
) {
  let parentInternal = false;
  if (parsed.parentId) {
    const parent = await prisma.reviewNote.findFirst({
      where: { id: parsed.parentId },
      select: { id: true, deliverableVersionId: true, parentId: true, internal: true },
    });
    if (!parent || parent.deliverableVersionId !== versionId || parent.parentId) {
      throw new ReviewSpaceError("bad_parent", "That note is not a top-level note on this version.");
    }
    if (parent.internal && author.kind === "CLIENT") {
      throw new ReviewSpaceError("bad_parent", "A client cannot reply to an internal note.");
    }
    parentInternal = parent.internal;
  }

  // Nobody can read the time from another site's player, so a note on a link
  // cut is a general note whichever door it came through.
  const version = await prisma.deliverableVersion.findFirst({
    where: { id: versionId },
    select: { contentType: true },
  });
  const onLink = isReviewLinkContentType(version?.contentType);

  const { tenantId } = requireTenant();
  // review_note_created is queued in the same transaction; an internal note
  // is never announced.
  return prisma.$transaction(async (tx) => {
    const note = await tx.reviewNote.create({
      data: {
        tenantId,
        deliverableVersionId: versionId,
        parentId: parsed.parentId,
        timeMs: onLink ? null : parsed.timeMs,
        endTimeMs: onLink ? null : parsed.endTimeMs,
        body: parsed.body,
        annotation: onLink ? undefined : (parsed.annotation ?? undefined),
        authorKind: author.kind,
        authorName: author.name,
        authorUserId: author.userId ?? null,
        reviewLinkId: author.reviewLinkId ?? null,
        // A reply inherits its parent's internal flag; a top-level note carries
        // whatever the parser already decided (a CLIENT can never set it true).
        internal: parsed.parentId ? parentInternal : parsed.internal,
      },
    });
    await emitReviewNoteCreated(tx, note.id);
    return note;
  });
}

export async function setNoteResolved(noteId: string, resolved: boolean, byName: string) {
  const note = await prisma.reviewNote.findFirst({ where: { id: noteId }, select: { parentId: true } });
  if (!note) throw new ReviewSpaceError("not_found", "Note not found.");
  if (note.parentId) throw new ReviewSpaceError("bad_parent", "Only a top-level note can be resolved.");
  return prisma.reviewNote.update({
    where: { id: noteId },
    data: resolved
      ? { resolvedAt: new Date(), resolvedByName: byName }
      : { resolvedAt: null, resolvedByName: null },
  });
}

/* ------------------------------------------------------------------ */
/* Decisions                                                           */
/* ------------------------------------------------------------------ */

const DECISION_TO_DELIVERABLE_STATUS = {
  APPROVED: "APPROVED",
  REVISION_REQUESTED: "REVISION",
} as const;

export async function decideVersion(
  versionId: string,
  decision: Extract<ReviewStatus, "APPROVED" | "REVISION_REQUESTED">,
  byName: string,
) {
  return prisma.$transaction(async (tx) => {
    const version = await tx.deliverableVersion.findUnique({
      where: { id: versionId },
      select: { id: true, deliverableId: true },
    });
    if (!version) throw new ReviewSpaceError("not_found", "Version not found.");

    const newest = await tx.deliverableVersion.findFirst({
      where: { deliverableId: version.deliverableId },
      orderBy: { versionNumber: "desc" },
      select: { id: true },
    });
    if (!newest || newest.id !== versionId) {
      throw new ReviewSpaceError("stale_version", "Only the newest version can be decided.");
    }

    const decided = await tx.deliverableVersion.update({
      where: { id: versionId },
      data: { decision, decidedByName: byName, decidedAt: new Date() },
    });

    const before = await tx.deliverable.findFirst({
      where: { id: version.deliverableId },
      select: { status: true },
    });
    const nextStatus = DECISION_TO_DELIVERABLE_STATUS[decision];
    await tx.deliverable.update({
      where: { id: version.deliverableId },
      data: { status: nextStatus },
    });
    if (before) await emitDeliverableStatusChanged(tx, version.deliverableId, before.status, nextStatus);

    return decided;
  });
}

const VERSION_DECISION_TO_DELIVERABLE_STATUS = {
  PENDING: "IN_REVIEW",
  APPROVED: "APPROVED",
  REVISION_REQUESTED: "REVISION",
} as const satisfies Record<ReviewStatus, DeliverableStatus>;

/**
 * Removes the newest version while nobody has decided on it: the wrong file,
 * or a cut pulled before the client saw it. A decided version is the record
 * of what the client approved or sent back, and an older one is what the
 * newer cuts carried their notes from, so both stay. The version's notes go
 * with it (cascade).
 *
 * The upload set the deliverable to IN_REVIEW. If it is still there, the
 * status goes back to what the version before says, or IN_EDIT when no cut
 * is left. A status someone set by hand since the upload is left alone.
 *
 * Returns what the caller needs to remove the stored file afterwards.
 */
export async function removeNewestVersion(versionId: string) {
  return prisma.$transaction(async (tx) => {
    const version = await tx.deliverableVersion.findUnique({
      where: { id: versionId },
      select: { id: true, deliverableId: true, decision: true, blobUrl: true, contentType: true, versionNumber: true },
    });
    if (!version) throw new ReviewSpaceError("not_found", "Version not found.");

    const newest = await tx.deliverableVersion.findFirst({
      where: { deliverableId: version.deliverableId },
      orderBy: { versionNumber: "desc" },
      select: { id: true },
    });
    if (!newest || newest.id !== versionId) {
      throw new ReviewSpaceError("stale_version", "Only the newest version can be removed.");
    }
    if (version.decision !== "PENDING") {
      throw new ReviewSpaceError("decided", "A version with a decision on it stays as the record.");
    }

    await tx.deliverableVersion.delete({ where: { id: versionId } });

    const previous = await tx.deliverableVersion.findFirst({
      where: { deliverableId: version.deliverableId },
      orderBy: { versionNumber: "desc" },
      select: { decision: true },
    });
    const nextStatus: DeliverableStatus = previous
      ? VERSION_DECISION_TO_DELIVERABLE_STATUS[previous.decision]
      : "IN_EDIT";
    const reverted = await tx.deliverable.updateMany({
      where: { id: version.deliverableId, status: "IN_REVIEW" },
      data: { status: nextStatus },
    });
    if (reverted.count === 1) await emitDeliverableStatusChanged(tx, version.deliverableId, "IN_REVIEW", nextStatus);

    return {
      versionNumber: version.versionNumber,
      blobUrl: version.blobUrl,
      isLink: isReviewLinkContentType(version.contentType),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Review links                                                        */
/* ------------------------------------------------------------------ */

export async function createReviewLink(
  deliverableId: string,
  opts: {
    label?: string;
    passphrase?: string;
    allowComments?: boolean;
    allowDownload?: boolean;
    expiresAt?: Date | null;
    createdByUserId?: string | null;
  },
) {
  const { tenantId } = requireTenant();
  return prisma.reviewLink.create({
    data: {
      tenantId,
      deliverableId,
      token: generatePublicToken(),
      label: opts.label ?? null,
      passphraseHash: opts.passphrase ? hashReviewPassphrase(opts.passphrase) : null,
      allowComments: opts.allowComments ?? true,
      allowDownload: opts.allowDownload ?? false,
      expiresAt: opts.expiresAt ?? null,
      createdByUserId: opts.createdByUserId ?? null,
      publishedAt: null,
    },
  });
}

export async function updateReviewLink(
  linkId: string,
  patch: {
    label?: string;
    passphrase?: string | null;
    allowComments?: boolean;
    allowDownload?: boolean;
    expiresAt?: Date | null;
    publish?: boolean;
    revoke?: boolean;
  },
) {
  const existing = await prisma.reviewLink.findFirst({ where: { id: linkId }, select: { publishedAt: true } });
  if (!existing) throw new ReviewSpaceError("not_found", "Review link not found.");

  const data: Record<string, unknown> = {};
  if (patch.label !== undefined) data.label = patch.label;
  if (patch.passphrase !== undefined) {
    data.passphraseHash = patch.passphrase === null ? null : hashReviewPassphrase(patch.passphrase);
  }
  if (patch.allowComments !== undefined) data.allowComments = patch.allowComments;
  if (patch.allowDownload !== undefined) data.allowDownload = patch.allowDownload;
  if (patch.expiresAt !== undefined) data.expiresAt = patch.expiresAt;
  // publish only ever sets publishedAt once; publishing an already-published
  // link is a no-op, not a re-stamp of the date it first went live.
  if (patch.publish && !existing.publishedAt) data.publishedAt = new Date();
  if (patch.revoke) data.revokedAt = new Date();

  return prisma.reviewLink.update({ where: { id: linkId }, data });
}

export interface ResolvedReviewLink {
  link: {
    id: string;
    tenantId: string;
    deliverableId: string;
    label: string | null;
    allowComments: boolean;
    allowDownload: boolean;
    publishedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    hasPassphrase: boolean;
  };
  state: ReturnType<typeof reviewLinkState>;
}

/**
 * Exact-token crossing for the public review surface. Delegates the unscoped
 * lookup to lib/public-tokens.ts (the one sanctioned crossing) and hands back
 * only the coordinates a caller needs to enter withTenant. State is reported,
 * never filtered on here, because a revoked or expired link still has to
 * render its own "this link is off" page instead of a bare not-found.
 */
export async function resolveReviewLink(token: string): Promise<ResolvedReviewLink | null> {
  const row = await resolveReviewLinkByToken(token);
  if (!row) return null;
  return {
    link: {
      id: row.id,
      tenantId: row.tenantId,
      deliverableId: row.deliverableId,
      label: row.label,
      allowComments: row.allowComments,
      allowDownload: row.allowDownload,
      publishedAt: row.publishedAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      hasPassphrase: Boolean(row.passphraseHash),
    },
    state: reviewLinkState(row),
  };
}

export async function recordLinkView(linkId: string) {
  return prisma.reviewLink.update({
    where: { id: linkId },
    data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
  });
}
