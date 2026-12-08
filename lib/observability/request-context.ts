/**
 * Per-request correlation id, held in AsyncLocalStorage.
 *
 * The id is minted once at the edge (proxy.ts), travels inbound on the
 * `x-request-id` request header, and goes back out on the `x-request-id`
 * response header so the person who saw the 500 can quote it. Server code
 * reads it from here, and the two request seams enter the scope:
 * lib/route-tenant.ts for API routes, lib/page-tenant.ts for pages.
 *
 * Every structured log line and every monitoring event carries it, so a
 * reported error resolves to the exact log lines of the request that produced
 * it. Without it the two are only correlatable by timestamp, which does not
 * survive concurrency.
 *
 * Separate storage from lib/tenant-context.ts on purpose: unauthenticated
 * requests (public token pages, webhooks, /api/health) have a request id and
 * no tenant, and the tenant context must keep failing closed.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export {
  REQUEST_ID_HEADER,
  newRequestId,
  normalizeRequestId,
} from "./request-id";

export interface RequestContext {
  requestId: string;
  /** The matched route pattern where known, e.g. /app/clients/[id]. */
  route?: string;
}

/**
 * Published on globalThis for two reasons: it survives dev HMR, the same way
 * lib/tenant-context.ts and lib/prisma.ts cache theirs, and it is how
 * lib/logger.ts reads the correlation id without importing this module. That
 * second reason is load-bearing, because importing this module would put
 * `node:async_hooks` into the logger's graph and fail the browser build. The
 * slot name is mirrored in ./ambient.ts, and a test asserts they still agree.
 */
type GlobalRequestContextCache = {
  __peRequestContextStorage?: AsyncLocalStorage<RequestContext>;
};

const cache = globalThis as unknown as GlobalRequestContextCache;
const storage = (cache.__peRequestContextStorage ??=
  new AsyncLocalStorage<RequestContext>());

/**
 * Runs `fn` with a correlation id attached to the whole async subtree.
 *
 * Same pitfall as withTenant: the callback's result is awaited INSIDE the
 * scope so lazy thenables still see the context.
 */
export async function runWithRequestContext<T>(
  ctx: RequestContext,
  fn: () => T | Promise<T>,
): Promise<T> {
  return storage.run({ ...ctx }, async () => await fn());
}

/** The current request context, or undefined outside a request seam. */
export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/**
 * The current correlation id, or undefined.
 *
 * Deliberately does NOT invent one when there is no context. A fabricated id
 * correlates nothing, and a log line carrying it would look traceable when it
 * is not.
 */
export function getRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
