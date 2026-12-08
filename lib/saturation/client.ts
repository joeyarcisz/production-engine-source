/**
 * Read-only client for the Saturation API (https://docs.saturation.io).
 *
 * Called with the access token from "Sign in with Saturation"
 * (lib/saturation/oauth.ts), sent as `Authorization: Bearer`.
 *
 * Money arrives in major units (dollars), sometimes fractional: a live
 * workspace sent `1500` for a $1,500 voice-over line and `54980.9` for an
 * actual (checked 2026-09-23). saturationCents() converts to PE's cents.
 * Transactions are the exception: /transactions sends minor units (cents), as
 * the spec says. Live on 2026-09-28, every coded Commercial Demo transaction
 * summed to exactly 100 times its line's dollar actual, so
 * saturationTransactionCents() takes the number as cents. Only the fields the
 * import reads are typed; the API sends more.
 */

export const SATURATION_API_BASE = "https://next-api.saturation.io/v1";
const TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 100;
/** Saturation's /transactions answers 500 at a page of 100 for at least one live project; 25 tests whether page size is the cause. */
const TRANSACTIONS_PAGE_LIMIT = 25;
/** Hard stop so a runaway cursor can never loop forever. */
const MAX_PAGES = 50;

export type SaturationWorkspace = {
  workspaceId: string;
  workspaceName: string;
  workspaceRole?: string;
};

export type SaturationMe = {
  id: string;
  type: string;
  email?: string;
  name?: string;
  workspaces: SaturationWorkspace[];
};

export type SaturationProject = {
  id: string;
  slug: string;
  name: string;
  status: "active" | "archived";
  summary?: string | null;
  projectType?: string | null;
  updatedAt: string;
};

export type SaturationPhase = {
  id: string;
  type: "estimate" | "actual" | "rollup" | "committed";
  name: string;
  sort: number;
  isHidden: boolean;
};

/** Saturation dollars to PE cents, rounded to the cent. */
export function saturationCents(amount: number | null | undefined): number {
  return typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

/** A Saturation transaction amount, already in cents, to PE cents. */
export function saturationTransactionCents(amount: number | null | undefined): number {
  return typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount) : 0;
}

export type SaturationPhaseValues = {
  amount: number;
  currency: string;
};

export type SaturationBudgetLine = {
  id: string;
  accountId?: string | null;
  path?: string | null;
  type: "account" | "line" | "subtotal" | "fringe" | "markup" | "credit" | "banner";
  description: string;
  parentId: string | null;
  depth?: number;
  sort: number;
  notes?: string | null;
  phaseTotals?: Record<string, SaturationPhaseValues>;
};

export type SaturationBudgetTotals = {
  totals: Record<string, SaturationPhaseValues>;
};

/** One actual (card, bank or manual) in Saturation. */
export type SaturationTransaction = {
  id: string;
  projectId?: string | null;
  budgetLineId?: string | null;
  contactId?: string | null;
  amount?: SaturationPhaseValues | null;
  timestamp?: string | null;
  merchant?: string | null;
  description?: string | null;
  status?: string | null;
  source?: string | null;
};

/** A Saturation failure with copy that is safe to show the producer. */
export class SaturationError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SaturationError";
  }
}

type FetchLike = typeof fetch;

export class SaturationClient {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private async get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${SATURATION_API_BASE}${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { Authorization: `Bearer ${this.token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new SaturationError("Saturation did not respond. Try again in a minute.", 502);
    }
    if (res.status === 401 || res.status === 403) {
      throw new SaturationError(
        "Saturation turned down the sign-in. Sign in with Saturation again.",
        401,
      );
    }
    if (res.status === 404) {
      throw new SaturationError("That Saturation project was not found, or this sign-in cannot see it.", 404);
    }
    if (res.status === 429) {
      throw new SaturationError("Saturation is rate limiting requests. Try again in a minute.", 429);
    }
    if (!res.ok) {
      // Saturation's own error code and message name the cause; without them
      // a 500 on one endpoint is undiagnosable from here.
      const body = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
      const detail = [body?.code, body?.message]
        .filter((part): part is string => typeof part === "string" && part.trim() !== "")
        .join(": ")
        .slice(0, 200)
        .replace(/[.\s]+$/, "");
      throw new SaturationError(
        `Saturation returned an error (${res.status})${detail ? `: ${detail}` : ""}.`,
        502,
      );
    }
    return (await res.json()) as T;
  }

  private async list<T>(path: string, query: Record<string, string> = {}, pageLimit = PAGE_LIMIT): Promise<T[]> {
    const rows: T[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const body = await this.get<{ data: T[]; nextCursor?: string | null }>(path, {
        ...query,
        limit: String(pageLimit),
        ...(cursor ? { cursor } : {}),
      });
      rows.push(...body.data);
      cursor = body.nextCursor;
      if (!cursor) return rows;
    }
    throw new SaturationError("Saturation returned more pages than the import allows.", 502);
  }

  me() {
    return this.get<SaturationMe>("/me");
  }

  projects() {
    return this.list<SaturationProject>("/projects", { status: "active" });
  }

  project(projectId: string) {
    return this.get<SaturationProject>(`/projects/${encodeURIComponent(projectId)}`);
  }

  async phases(projectId: string) {
    const body = await this.get<{ data: SaturationPhase[] } | SaturationPhase[]>(
      `/projects/${encodeURIComponent(projectId)}/budget/phases`,
    );
    return Array.isArray(body) ? body : body.data;
  }

  budgetLines(projectId: string) {
    return this.list<SaturationBudgetLine>(
      `/projects/${encodeURIComponent(projectId)}/budget/lines`,
      { expand: "phaseTotals" },
    );
  }

  transactions(projectId: string) {
    return this.list<SaturationTransaction>("/transactions", { projectId }, TRANSACTIONS_PAGE_LIMIT);
  }

  /** The workspace's newest transactions, one page, no project filter. */
  async recentTransactions() {
    const body = await this.get<{ data: SaturationTransaction[] }>("/transactions", {
      limit: String(TRANSACTIONS_PAGE_LIMIT),
    });
    return body.data;
  }

  budgetTotals(projectId: string) {
    return this.get<SaturationBudgetTotals>(
      `/projects/${encodeURIComponent(projectId)}/budget/totals`,
    );
  }
}
