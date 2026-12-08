/**
 * How logging and monitoring read per-request state WITHOUT importing the
 * modules that hold it.
 *
 * THIS MODULE MUST HAVE NO IMPORTS. Two constraints meet in lib/logger.ts,
 * which 344 modules import and which is genuinely reachable from the browser
 * bundle: a client component can transitively import a module that imports
 * lib/logger.ts (this was proven by the since-removed rentals feature, whose
 * quote form chained into the logger through a tax-calculation module):
 *
 * 1. The logger must not reach the tenant module. The public marketing
 *    estimator imports it and is required to be structurally unable to reach
 *    tenant scope, proven over the transitive import closure by
 *    tests/platform/marketing-estimator-isolation.test.ts.
 *
 * 2. The logger must not reach `node:async_hooks`, not even through a shared
 *    third module. An earlier version of this file exported
 *    `setTenantSignalResolver` for lib/tenant-context.ts to call. That single
 *    import edge was enough: Turbopack scope-hoists a shared module together
 *    with its importers, so a module imported by both the logger and the
 *    AsyncLocalStorage-holding tenant module put `node:async_hooks` into the
 *    browser chunking context and failed the build on an unrelated client
 *    module (surfaced at the time in the since-removed rentals feature).
 *
 * So there is no registration call and no import edge in either direction.
 * Both holders already publish their AsyncLocalStorage on a globalThis slot,
 * which they do anyway so the instance survives dev HMR, and this module reads
 * those slots structurally. When neither holder has been loaded, which is the
 * case in the browser and in the marketing stack, both reads return undefined.
 * That is the correct answer there: no request scope, no workspace.
 *
 * The slot names are duplicated here by necessity. tests/platform/
 * observability-correlation.test.ts asserts they still match the names the
 * holders publish, so the two cannot drift apart silently.
 */

/** The workspace identity worth attaching to a log line or an event. */
export interface TenantSignal {
  tenantId?: string;
  userId?: string;
  role?: string;
}

/** The per-request correlation state. */
export interface RequestSignal {
  requestId: string;
  route?: string;
}

/** Must match lib/tenant-context.ts. */
export const TENANT_STORAGE_SLOT = "__peTenantContextStorage";
/** Must match lib/observability/request-context.ts. */
export const REQUEST_STORAGE_SLOT = "__peRequestContextStorage";

/** The shape both slots satisfy, described rather than imported. */
interface StoreLike<T> {
  getStore(): T | undefined;
}

type Slots = {
  [TENANT_STORAGE_SLOT]?: StoreLike<TenantSignal>;
  [REQUEST_STORAGE_SLOT]?: StoreLike<RequestSignal>;
};

function slots(): Slots {
  return globalThis as unknown as Slots;
}

/**
 * Neither of these throws. Callers are log lines and error reporters, which
 * run inside catch blocks where a second failure is expensive: it would
 * replace a diagnosable 500 with an undiagnosable one.
 */
export function currentTenantSignal(): TenantSignal | undefined {
  try {
    const store = slots()[TENANT_STORAGE_SLOT];
    const ctx = store?.getStore();
    if (!ctx) return undefined;
    // Copied field by field so nothing else on the context can reach a log
    // line or a third-party monitoring destination by accident.
    return { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
  } catch {
    return undefined;
  }
}

export function currentRequestSignal(): RequestSignal | undefined {
  try {
    return slots()[REQUEST_STORAGE_SLOT]?.getStore();
  } catch {
    return undefined;
  }
}
