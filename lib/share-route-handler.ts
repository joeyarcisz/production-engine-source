/**
 * Factory for share-link API route handlers.
 *
 * Each doc type's share route is just:
 *
 *   const handlers = createShareHandlers({ model: prisma.callSheet, ... });
 *   export const GET = handlers.GET;
 *   export const POST = handlers.POST;
 *   export const DELETE = handlers.DELETE;
 *
 * All the auth/validation/state-building/logging lives here in one place.
 *
 * Ownership: every method gates on `model.findFirst({where:{id}})`, which is
 * tenant-scoped by the Prisma extension. Bare `findUnique` / `update` /
 * `delete` ops bypass that extension (see lib/prisma.ts), so a tenant-scoped
 * pre-flight is required before any mutate.
 *
 * A closed job: issuing a link refuses and revoking does not, for every record
 * kind, which is why the rule lives here and not in the routes. POST writes a
 * new public door onto the job's record, so it refuses with the same 409 as
 * every other write to a closed job (lib/wrap-access.ts). DELETE stays open:
 * cutting a client off after close is the safety action, and a closed job must
 * never hold a link its producer cannot take back. The treatment link follows
 * the same line: its send refuses and its view-token revoke does not
 * (app/api/production/projects/[id]/treatment/[treatmentId]).
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "./admin-auth";
import { withTenantRoute } from "./route-tenant";
import { logError } from "./logger";
import { refuseIfLinkedProjectClosed } from "./wrap-access";
import {
  expiryFromOption,
  generateShareToken,
  shareStateFor,
  SHARE_EXPIRY_OPTIONS,
  type ShareExpiryOption,
} from "./share-tokens";

interface ShareableModel {
  findFirst(args: {
    where: { id: string };
    select: { shareToken: true; shareExpiresAt: true };
  }): Promise<{ shareToken: string | null; shareExpiresAt: Date | null } | null>;
  findFirst(args: {
    where: { id: string };
    select: { projectId: true };
  }): Promise<{ projectId: string | null } | null>;
  update: (args: {
    where: { id: string };
    data: { shareToken: string | null; shareExpiresAt: Date | null };
    select: { shareToken: true; shareExpiresAt: true };
  }) => Promise<{ shareToken: string | null; shareExpiresAt: Date | null }>;
}

export function createShareHandlers(config: {
  /** Prisma delegate: e.g. prisma.callSheet */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any;
  /** URL path prefix for the public viewer, e.g. "cs" → /cs/[token] */
  pathPrefix: string;
  /** Used in logError and error responses */
  logRoute: string;
  /**
   * True for a bid (a brief or an estimate), which stands when its job is moved
   * to Deleted: promote re-links a brief whose job was deleted. Only a job
   * closed through Wrap then refuses a new link. A production record (a call
   * sheet, shot list or schedule) is the job's own and refuses either.
   */
  outlivesDeletedJob?: boolean;
}) {
  const model = config.model as ShareableModel;

  async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
  ) {
    const authError = await authorizeRequest({ adminOnly: true });
    if (authError) return authError;

    try {
      const { id } = await params;
      const record = await model.findFirst({
        where: { id },
        select: { shareToken: true, shareExpiresAt: true },
      });
      if (!record) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      return NextResponse.json(
        shareStateFor(config.pathPrefix, record, request),
      );
    } catch (error) {
      logError({ route: `GET ${config.logRoute}` }, error);
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  }

  async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
  ) {
    const authError = await authorizeRequest({ adminOnly: true });
    if (authError) return authError;

    try {
      const { id } = await params;
      const owned = await model.findFirst({
        where: { id },
        select: { projectId: true },
      });
      if (!owned) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      const closedRefusal = await refuseIfLinkedProjectClosed(
        owned.projectId,
        "issue a new share link",
        { outlivesDeletedJob: config.outlivesDeletedJob },
      );
      if (closedRefusal) return closedRefusal;
      const body = await request.json().catch(() => ({}));
      const expiryOption: ShareExpiryOption =
        Object.hasOwn(SHARE_EXPIRY_OPTIONS, body.expiry) ? body.expiry : "30d";

      const shareToken = generateShareToken();
      const shareExpiresAt = expiryFromOption(expiryOption);

      const updated = await model.update({
        where: { id },
        data: { shareToken, shareExpiresAt },
        select: { shareToken: true, shareExpiresAt: true },
      });

      return NextResponse.json(
        shareStateFor(config.pathPrefix, updated, request),
      );
    } catch (error) {
      logError({ route: `POST ${config.logRoute}` }, error);
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  }

  async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
  ) {
    const authError = await authorizeRequest({ adminOnly: true });
    if (authError) return authError;

    try {
      const { id } = await params;
      const owned = await model.findFirst({
        where: { id },
        select: { shareToken: true, shareExpiresAt: true },
      });
      if (!owned) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      // No closed-job refusal, on purpose: revoking stays open (file header).
      const updated = await model.update({
        where: { id },
        data: { shareToken: null, shareExpiresAt: null },
        select: { shareToken: true, shareExpiresAt: true },
      });
      return NextResponse.json(
        shareStateFor(config.pathPrefix, updated, request),
      );
    } catch (error) {
      logError({ route: `DELETE ${config.logRoute}` }, error);
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  }

  // PE seam: enterTenantScope (enterWith) inside authorizeRequest does not
  // propagate back to this continuation on Node 22, so the scoped queries
  // above would throw without a real scope. withTenantRoute provides it.
  return {
    GET: withTenantRoute(GET),
    POST: withTenantRoute(POST),
    DELETE: withTenantRoute(DELETE),
  };
}
