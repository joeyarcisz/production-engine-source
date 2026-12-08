import { NextResponse } from "next/server";
import { getClientSession, hasProjectAccess } from "./client-auth";
import { prisma } from "./prisma";

/**
 * The portal's door into the review room. A signed-in portal client reaches a
 * deliverable's room only when their session can see the project and the
 * producer marked the deliverable client-visible, the same two checks the
 * portal's screening routes make. Runs inside withPortalRoute's tenant scope.
 *
 * Every refusal is a response the route returns as is, so the four portal
 * review routes cannot drift apart on who gets in.
 */

export type PortalReviewGate =
  | {
      ok: true;
      /** The name stamped on the client's notes and decisions. */
      clientName: string;
      deliverable: { id: string; title: string; projectId: string };
    }
  | { ok: false; response: NextResponse };

export async function openPortalReview(projectId: string, deliverableId: string): Promise<PortalReviewGate> {
  const session = await getClientSession();
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!(await hasProjectAccess(projectId))) {
    return { ok: false, response: NextResponse.json({ error: "Access denied" }, { status: 403 }) };
  }
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId, projectId, clientVisible: true },
    select: { id: true, title: true, projectId: true },
  });
  if (!deliverable) {
    return { ok: false, response: NextResponse.json({ error: "Deliverable not found" }, { status: 404 }) };
  }
  // A share-code session has no person behind it, the same "Guest" the
  // screening routes stamp.
  const clientName = session.type === "user" ? session.user.name : "Guest";
  return { ok: true, clientName, deliverable };
}

/** The version, only when it belongs to the deliverable the gate opened. */
export async function findPortalVersion(deliverableId: string, versionId: string) {
  return prisma.deliverableVersion.findFirst({
    where: { id: versionId, deliverableId },
    select: { id: true, durationMs: true, contentType: true, blobUrl: true, fileName: true },
  });
}
