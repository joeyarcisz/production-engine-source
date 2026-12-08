/**
 * Prisma clients, Layer B of the tenant isolation design.
 *
 *  - `prisma` (default): the SCOPED client. Every query on a [SCOPED] model
 *    is auto-stamped/auto-filtered with the AsyncLocalStorage tenant context
 *    via applyTenantScope (pure, tested in tests/platform/tenant-scope.test.ts).
 *    Fails closed outside a tenant scope.
 *  - `prismaUnsafe`: the raw, UNSCOPED client. For prisma/seed.ts, scripts,
 *    and app/(platform-admin)/** cross-tenant reads ONLY, enforced by
 *    scripts/check-tenancy.mjs (`npm run check:tenancy`).
 *
 * Both are lazy: importing this module never constructs a client or reads
 * env, so pure modules and tests can import types/helpers freely.
 *
 * NOTE: the pgvector KB (lib/estimator-kb.ts) deliberately stays on the raw
 * `pg` pool OUTSIDE these clients: it is platform-shared curated rate IP,
 * read-only at launch (launch-plan convention #6).
 */
import { PrismaClient } from "@prisma/client";
import { assertLocalDevelopmentDatabase } from "./development-database";
import { getTenant } from "./tenant-context";
import { applyTenantScope } from "./tenant-scope";

/** Wraps a base client with the tenant-scoping extension. */
export function buildScopedClient(base: PrismaClient) {
  return base.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scoped = applyTenantScope(
            {
              model,
              operation,
              args: (args ?? {}) as Record<string, unknown>,
            },
            getTenant()
          );
          return query(scoped as typeof args);
        },
      },
    },
  });
}

export type ScopedPrismaClient = ReturnType<typeof buildScopedClient>;

type GlobalCache = {
  __pePrismaBase?: PrismaClient;
  __pePrismaScoped?: ScopedPrismaClient;
};
const globalCache = globalThis as unknown as GlobalCache;

function getBase(): PrismaClient {
  // globalThis cache survives Next.js dev HMR (standard Prisma singleton).
  if (!globalCache.__pePrismaBase) {
    // Construction is when the connection string is read, so it is the moment
    // to refuse one that is not on this machine. See lib/development-database.ts
    // for what a pulled deployment environment did to every checkout here.
    assertLocalDevelopmentDatabase();
    globalCache.__pePrismaBase = new PrismaClient();
  }
  return globalCache.__pePrismaBase;
}

function getScoped(): ScopedPrismaClient {
  globalCache.__pePrismaScoped ??= buildScopedClient(getBase());
  return globalCache.__pePrismaScoped;
}

/** Lazy proxy so importing this module has no side effects. */
function lazy<T extends object>(make: () => T): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      const instance = make() as Record<string | symbol, unknown>;
      const value = instance[prop];
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(instance)
        : value;
    },
    has(_target, prop) {
      return prop in (make() as object);
    },
  });
}

/** Tenant-scoped client, the default for ALL application code. */
export const prisma: ScopedPrismaClient = lazy(getScoped);

/**
 * UNSCOPED client. Allowed only in prisma/, scripts/, tests/, and
 * app/(platform-admin)/**: `npm run check:tenancy` fails the build otherwise.
 */
export const prismaUnsafe: PrismaClient = lazy(getBase);
