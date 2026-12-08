/**
 * Shared pieces of the write services in lib/services (spec FR-011, FR-012).
 *
 * A service is the one write path for a record: the app's route handlers and
 * the REST API at /api/v1 both call it, so the tenant checks, the closed-job
 * refusal and the activity row cannot drift apart. A service never builds an
 * HTTP response. It throws ServiceError, and each caller turns that into its
 * own shape: the app keeps its `{ error }` bodies word for word, and v1 maps
 * it onto its error codes.
 */
import type { Prisma } from "@prisma/client";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

export type ServiceErrorCode = "not_found" | "project_closed" | "invalid" | "conflict" | "link_exists" | "not_link_owner" | "insufficient_scope";

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    readonly status: number,
    message: string,
    /** The input field at fault, in the API's snake_case, when there is one. */
    readonly param?: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

/**
 * Who made an API write. Absent for a signed-in producer in the app, whose
 * activity rows stay exactly as they were. `label` is the FR-011 actor:
 * `api:<token name>` today, `partner:<client name>` with partner OAuth.
 */
export type WriteActor = {
  label: string;
  via: "api" | "partner";
  credentialId: string;
};

export function apiActor(tokenName: string, tokenId: string): WriteActor {
  return { label: `api:${tokenName}`, via: "api", credentialId: tokenId };
}

/** The activity metadata that names an API actor, or undefined for the app. */
export function actorMetadata(actor: WriteActor | undefined): Record<string, string> | undefined {
  return actor ? { actor: actor.label, via: actor.via, credentialId: actor.credentialId } : undefined;
}

/**
 * One activity row for an API write (FR-011). App writes that never logged
 * keep not logging; this runs only when an actor is given. Like the app's own
 * activity writes, a failure here is logged and never fails the write.
 */
export async function logActorActivity(
  actor: WriteActor | undefined,
  entry: { type: "created" | "updated"; description: string; projectId?: string; metadata?: Record<string, unknown> },
): Promise<void> {
  if (!actor) return;
  try {
    await logActivity({
      type: entry.type,
      description: entry.description,
      projectId: entry.projectId,
      metadata: { ...(entry.metadata ?? {}), ...actorMetadata(actor) } as Prisma.InputJsonValue,
    });
  } catch (error) {
    logError({ route: `service activity (${actor.label})` }, error);
  }
}
