/**
 * Route-level clone seam (GLM Admin clone). Verified on Node 22:
 * AsyncLocalStorage.enterWith after an await does NOT reach the awaiting
 * caller's continuation, so the imperative enterTenantScope path cannot carry
 * scope into route bodies. This wrapper is the load-bearing scope instead:
 * it resolves the session ONCE, then runs the ENTIRE donor route body inside
 * withTenant (store.run, the documented, reliable form), with the billing
 * writable flag and the workspace timezone stamped.
 *
 * Copied donor routes keep calling requireAdminUser/authorizeRequest inside:
 * those remain the AUTH gate (401/403) and their scope entry is a harmless
 * no-op; the scope the queries actually see comes from here.
 *
 * No session → the handler runs unwrapped, its own auth guard returns 401
 * before any scoped query (and the fail-closed client throws if one slips).
 */
import { NextResponse } from "next/server";
import { routePattern, trackServerEvent } from "@/lib/server-analytics";
import { getSession, tenantContextFromSession } from "./app-auth";
import { withTenant } from "./tenant-context";
import { isWritable, TenantNotWritableError } from "./billing/enforcement";
import { prisma } from "./prisma";
import { decidePathAccess, holdsWorkspaceOwner } from "./section-permissions";
import { withRequestScope } from "./observability/request-scope";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (...args: any[]) => Promise<Response>;

export type ResolvedRouteContext = Awaited<ReturnType<typeof tenantContextFromSession>>;

/** Default resolver: verified session cookie → tenant context. Injectable so
 * the wrapper's scope mechanics are unit-testable without the Next runtime. */
async function resolveFromSession(): Promise<ResolvedRouteContext> {
  return tenantContextFromSession(await getSession());
}

/**
 * The request path, for the section gate. Route handlers are called as
 * `(request, context)`, so args[0] carries the URL. A shape we cannot read is
 * reported as null and the gate treats that as unclassified: deny.
 */
function requestPathname(args: unknown[]): string | null {
  const candidate = args[0];
  if (!candidate || typeof candidate !== "object") return null;
  const url = (candidate as { url?: unknown }).url;
  if (typeof url !== "string") return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}

/**
 * The request method, for the role half of the gate.
 *
 * Most admin requirements on /api are write-only: the section decides who reads
 * a document, the role decides who changes it, so the gate cannot answer
 * without knowing which this is. Null on a shape we cannot read, and the caller
 * denies, the same fail-closed rule the pathname above it follows, for the
 * same reason.
 */
function requestMethod(args: unknown[]): string | null {
  const candidate = args[0];
  if (!candidate || typeof candidate !== "object") return null;
  const method = (candidate as { method?: unknown }).method;
  return typeof method === "string" && method ? method.toUpperCase() : null;
}

/**
 * One server-side analytics event per write request, after the handler has
 * answered. Browser autocapture sees the click; this sees whether the click
 * became a committed change, on which route, with what status and how fast.
 * Reads are skipped (list fetches and polling would drown the signal) and the
 * raw path is not sent, only its pattern, so a token that rides in a path
 * segment never reaches analytics. trackServerEvent is fire-and-forget and
 * never throws, so this cannot change a response.
 */
function recordApiMutation(
  args: unknown[],
  response: Response,
  ctx: { tenantId: string; userId?: string; role?: string },
  durationMs: number,
): void {
  const method = requestMethod(args);
  if (!method || method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const pathname = requestPathname(args);
  if (!pathname) return;
  trackServerEvent(
    "api_mutation",
    { distinctId: ctx.userId ?? "server", tenantId: ctx.tenantId },
    {
      method,
      route: routePattern(pathname),
      status: response.status,
      duration_ms: durationMs,
      role: ctx.role ?? null,
    },
  );
}

/**
 * The methods a read-only workspace refuses. GET/HEAD/OPTIONS are the reads
 * the grace guarantee promises to keep working.
 */
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function withTenantRoute<H extends RouteHandler>(
  handler: H,
  resolve: () => Promise<ResolvedRouteContext> = resolveFromSession
): H {
  const wrapped = async (...args: Parameters<H>): Promise<Response> =>
    // Outermost so every exit below carries a correlation id, including the
    // unauthenticated 401 and the 403 from the authority gate. A denied
    // request is exactly the kind someone files a support ticket about.
    withRequestScope(async () => {
      const ctx = await resolve();
      if (!ctx) return handler(...args);

      // AUTHORITY GATE. Every route that enters a tenant scope passes through
      // here, which is why the check lives in the wrapper rather than in each
      // handler: a new route cannot forget to opt in, and an existing one
      // cannot lose the check in a refactor.
      //
      // The bypass is re-applied here rather than trusted from the context.
      // `sections` is optional on ResolvedTenantContext (a context built
      // directly, as tests and scripts do, may omit it), and an OWNER whose
      // grants failed to resolve must not be shut out of their own workspace.
      //
      // The skip is an OWNER's alone, not an admin's, because PATCH and DELETE
      // on /api/system/users/{id} demand an owner exactly. An admin runs the
      // full decision and is granted every section and every admin-level path
      // by it, so the only answer that changes is the owner-only one.
      //
      // 403, not 404: the caller is a known member of this workspace and the
      // section names are already public vocabulary in the nav, so there is
      // nothing to conceal and an honest status lets the UI say what happened.
      // (Cross-TENANT record probes are the case that must not be confirmed;
      // those still answer 404 via assertRelationTenant.)
      if (!holdsWorkspaceOwner(ctx.role)) {
        const pathname = requestPathname(args);
        const method = requestMethod(args);
        const decision = decidePathAccess(
          pathname ?? "",
          { role: ctx.role, sections: ctx.sections },
          // No method means a request shape we could not read. Naming one no
          // entry lists would SKIP the role check, so deny outright instead.
          method ?? "",
        );
        if (!decision.allow || !method) {
          // Two different refusals, said differently, because a member who
          // holds the section and lacks the role is told something untrue by
          // "you do not have access to this section". They do. They cannot
          // perform this operation on it, which is a thing an owner can fix
          // for them, and the message has to be actionable enough to ask.
          const roleRefused =
            decision.refusedBy === "workspaceAdmin" ||
            decision.refusedBy === "workspaceOwner";
          return NextResponse.json(
            {
              error: roleRefused
                ? decision.refusedBy === "workspaceOwner"
                  ? "This action needs the workspace owner."
                  : "This action needs a workspace owner or admin."
                : "You do not have access to this section of the workspace.",
              section: decision.section,
            },
            { status: 403 },
          );
        }
      }

      /* BILLING GATE. A workspace that is not writable (SUSPENDED after an
         expired trial, or CANCELED) keeps every read and refuses every
         mutation. That is the sentence lib/billing/enforcement.ts states, and
         enforcement already worked: the Prisma extension throws
         TenantNotWritableError on any mutation of a scoped model.

         It threw in the wrong place. The throw lands INSIDE the handler, and
         168 route files catch everything and answer 500, so a producer whose
         trial had lapsed clicked Save on a project, a call sheet, a crew
         member or an invoice and read "Internal server error" every time. The
         402 and the sentence telling them what to do were on the error object
         and never reached the screen. Measured on a suspended workspace,
         seven of seven creates answered 500.

         Refuse here instead, above the handler, for the same reason the
         authority gate lives here: a route cannot forget it, and the answer
         is an HTTP status rather than a database failure surfacing as a bug.

         Owners included: an owner is exactly who can resolve the billing
         this asks for. And only a method positively read as a mutation is
         refused: an unreadable request shape must not cost the workspace the
         reads it was promised. */
      if (!isWritable(ctx.status)) {
        const method = requestMethod(args);
        if (method && MUTATING_METHODS.has(method)) {
          const refusal = new TenantNotWritableError(ctx.status);
          return NextResponse.json(
            { error: refusal.message, status: ctx.status },
            { status: refusal.httpStatus },
          );
        }
      }

      const base = {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        role: ctx.role,
        accessibleProjectIds: ctx.accessibleProjectIds,
        writable: isWritable(ctx.status),
        // Carried so server analytics can describe the workspace the same way
        // the browser does. This wrapper rebuilds the ambient context by hand
        // rather than passing `ctx` through, so anything it omits is invisible
        // to everything running inside the scope.
        tenantSlug: ctx.tenantSlug,
        tenantName: ctx.tenantName,
        tenantStatus: ctx.tenantStatus,
        planTier: ctx.planTier,
        // The gate above decides whether this ROUTE may run. A handler can
        // still need the grants themselves: /api/app/onboarding is ungated and
        // answers with a map of the whole product, so it filters its own
        // response by what the caller can open.
        sections: ctx.sections,
      };
      return withTenant(base, async () => {
        // Timezone is cosmetic (date display); a config-read failure must never
        // take the route down with it.
        let timezone: string | undefined;
        try {
          const config = await prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } });
          timezone = config?.ianaTimezone ?? undefined;
        } catch {
          timezone = undefined;
        }
        return withTenant({ ...base, timezone }, async () => {
          const startedAt = Date.now();
          const response = await handler(...args);
          recordApiMutation(args, response, ctx, Date.now() - startedAt);
          return response;
        });
      });
    });
  return wrapped as H;
}
