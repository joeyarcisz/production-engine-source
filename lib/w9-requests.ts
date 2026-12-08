import { type TaxClassification, W9RequestStatus, W9Status } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export {
  isAllowedW9ContentType,
  resolveW9ContentType,
  sanitizeW9FileName,
  W9_ALLOWED_CONTENT_TYPES,
  W9_MAX_FILE_SIZE,
} from "@/lib/w9-upload-policy";

/** A W-9 link stays open until the form comes back or the request is cancelled. */
export function makeW9RequestExpiresAt(_now = new Date()): Date | null {
  return null;
}

export function buildW9UploadUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/w9/${token}`;
}

export function isW9RequestExpired(
  request: { status: string; expiresAt: Date | string | null },
  now = new Date(),
): boolean {
  // A row the system already wrote off is expired whatever its date says.
  // Without this an EXPIRED request with a cleared or future expiresAt read as
  // live, and the public route accepted an upload against it.
  if (request.status === W9RequestStatus.EXPIRED) return true;
  if (request.status === "RECEIVED" || request.status === "CANCELLED") {
    return false;
  }
  if (!request.expiresAt) return false;
  const expiresAt =
    request.expiresAt instanceof Date ? request.expiresAt : new Date(request.expiresAt);
  return expiresAt.getTime() < now.getTime();
}

/** A post that did not win the claim. The caller answers 409 and drops its blob. */
export class W9UploadConflictError extends Error {
  readonly httpStatus = 409;
  constructor(message = "This W-9 request is no longer accepting uploads.") {
    super(message);
    this.name = "W9UploadConflictError";
  }
}

/** The scoped client or an interactive `tx` taken from it. */
type W9TransactionClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Flip the crew/cast projections that answer "is this person's W-9 on file".
 * Runs inside the claiming transaction so it cannot fire for a post that lost.
 */
async function markW9ReceivedForPerson(
  tx: W9TransactionClient,
  {
    tenantId,
    personId,
    receivedAt,
  }: {
    tenantId: string;
    personId: string;
    receivedAt: Date;
  },
) {
  const [crewMembers, castMembers] = await Promise.all([
    tx.crewMember.findMany({
      where: { tenantId, personId, deletedAt: null },
      select: { id: true },
    }),
    tx.castMember.findMany({
      where: { tenantId, personId, deletedAt: null },
      select: { id: true },
    }),
  ]);

  const crewMemberIds = crewMembers.map((crew) => crew.id);
  const castMemberIds = castMembers.map((cast) => cast.id);

  await tx.crewMember.updateMany({
    where: { tenantId, personId, deletedAt: null },
    data: { w9OnFile: true },
  });

  if (crewMemberIds.length > 0) {
    await tx.startworkPacket.updateMany({
      where: { crewMemberId: { in: crewMemberIds }, w9Received: false },
      data: { w9Received: true, w9ReceivedAt: receivedAt },
    });
  }

  if (castMemberIds.length > 0) {
    await tx.projectCast.updateMany({
      where: {
        castMemberId: { in: castMemberIds },
        w9Status: { not: W9Status.RECEIVED },
      },
      data: { w9Status: W9Status.RECEIVED },
    });
  }

  return {
    crewMembersUpdated: crewMemberIds.length,
    castMembersUpdated: castMemberIds.length,
  };
}

/**
 * Claim a W-9 request for one upload, atomically.
 *
 * The public route has no session and no serialization: a double-submit, a
 * retry, or a second holder of the link can all reach it at once. The old path
 * read the row, checked the status, and then wrote RECEIVED unconditionally,
 * so a later post silently replaced an earlier person's filed W-9 and re-fired
 * the projection.
 *
 * `updateMany` is the compare-and-set (same precedent as
 * lib/shoot-approvals.ts): the status and expiry guards live in the WHERE, and
 * lib/tenant-scope.ts AND-s a tenantId filter onto updateMany, which a bare-id
 * `update` does not get. Zero rows changed means someone else won, and the
 * caller gets W9UploadConflictError rather than a stack trace or a silent
 * overwrite. Replaying the SAME file is treated as the network retry it almost
 * always is: no second claim, no second projection.
 */
export async function finalizeW9Upload({
  requestId,
  token,
  tenantId,
  personId,
  vendorId,
  receivedAt,
  fileUrl,
  fileName,
  fileSize,
  fileType,
  uploadedByName,
  uploadedIp,
  uploadedUserAgent,
  taxClassification = null,
}: {
  requestId: string;
  token: string;
  tenantId: string;
  /** Exactly one of personId / vendorId is set, as on the row. */
  personId: string | null;
  vendorId: string | null;
  receivedAt: Date;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  uploadedByName: string;
  uploadedIp: string | null;
  uploadedUserAgent: string | null;
  /**
   * Line 3a as the payee declared it. Kept on the request, and copied to the
   * payee's record only where none is recorded: a producer's entry wins.
   */
  taxClassification?: TaxClassification | null;
}): Promise<{
  claimed: boolean;
  crewMembersUpdated: number;
  castMembersUpdated: number;
}> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.w9Request.findFirst({
      where: { id: requestId, token, tenantId, personId, vendorId },
      select: { status: true, fileUrl: true, expiresAt: true },
    });
    if (!current) throw new W9UploadConflictError("W-9 request not found.");
    if (current.status === W9RequestStatus.RECEIVED && current.fileUrl === fileUrl) {
      return { claimed: false, crewMembersUpdated: 0, castMembersUpdated: 0 };
    }
    if (
      current.status !== W9RequestStatus.REQUESTED &&
      current.status !== W9RequestStatus.VIEWED
    ) {
      throw new W9UploadConflictError();
    }
    if (isW9RequestExpired(current, receivedAt)) {
      throw new W9UploadConflictError("This W-9 request has expired.");
    }

    const claimed = await tx.w9Request.updateMany({
      where: {
        id: requestId,
        token,
        tenantId,
        personId,
        vendorId,
        status: { in: [W9RequestStatus.REQUESTED, W9RequestStatus.VIEWED] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: receivedAt } }],
      },
      data: {
        status: W9RequestStatus.RECEIVED,
        fileUrl,
        fileName,
        fileSize,
        fileType,
        uploadedAt: receivedAt,
        uploadedByName: uploadedByName.slice(0, 200),
        uploadedIp,
        uploadedUserAgent,
        taxClassification,
      },
    });
    if (claimed.count !== 1) throw new W9UploadConflictError();

    if (vendorId) {
      await tx.vendor.updateMany({ where: { id: vendorId, tenantId }, data: { w9OnFile: true } });
      if (taxClassification) {
        await tx.vendor.updateMany({
          where: { id: vendorId, tenantId, taxClassification: null },
          data: { taxClassification },
        });
      }
      return { claimed: true, crewMembersUpdated: 0, castMembersUpdated: 0 };
    }
    if (!personId) throw new W9UploadConflictError("W-9 request has no payee.");
    if (taxClassification) {
      await tx.crewMember.updateMany({
        where: { tenantId, personId, deletedAt: null, taxClassification: null },
        data: { taxClassification },
      });
    }
    const projection = await markW9ReceivedForPerson(tx, {
      tenantId,
      personId,
      receivedAt,
    });
    return { claimed: true, ...projection };
  });
}
