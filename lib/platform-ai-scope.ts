/**
 * The one way AI may run with no workspace: an explicit platform-operator scope.
 *
 * lib/ai/spend-guard.ts refuses every model call made outside a workspace,
 * because nothing pays for it. The exception is the platform operator's own
 * work (a smoke check or benchmark of the public estimator), which enters this
 * scope after proving it holds the operator secret. Calls made inside it draw
 * on PE_PLATFORM_AI_USD_CAP, whose default is $0, so the scope grants nothing
 * until the owner sets a budget.
 *
 * It lives outside lib/ai/ on purpose: the public estimator route enters it,
 * and that route's import closure may not reach lib/ai/
 * (tests/platform/marketing-estimator-isolation.test.ts).
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface PlatformAiScope {
  /** Short label for logs, e.g. "public-estimator-operator". */
  label: string;
}

type GlobalPlatformAiScopeCache = {
  __pePlatformAiScopeStorage?: AsyncLocalStorage<PlatformAiScope>;
};

// Cached on globalThis for the same reason as the tenant context: the metered
// provider is installed from instrumentation.ts, which can load its own copy of
// this module, and both copies must read one store.
const cache = globalThis as unknown as GlobalPlatformAiScopeCache;
const storage = (cache.__pePlatformAiScopeStorage ??=
  new AsyncLocalStorage<PlatformAiScope>());

/** Runs `fn` as platform-operator work. The result is awaited inside the scope. */
export async function withPlatformAiScope<T>(
  label: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  return storage.run({ label }, async () => await fn());
}

export function getPlatformAiScope(): PlatformAiScope | null {
  return storage.getStore() ?? null;
}
