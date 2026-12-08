/**
 * Frame.io V4 sign-in helpers. Adobe IMS answers for the person, but Frame.io
 * answers for the workspace: an IMS token can be perfectly valid while the
 * Adobe organization blocks third-party apps, or has no Frame.io API
 * entitlement, and every V4 call then returns 401 or 403. Those two cases are
 * the customer's admin to fix, never a retry, so they get their own plain
 * result codes instead of the generic "could not be connected".
 */

export const FRAMEIO_API_BASE = "https://api.frame.io/v4";

/** Result codes the integrations page knows how to explain. */
export type FrameioBlockedResult = "admin-blocked" | "not-entitled";

/**
 * Reads the error Adobe IMS put on the callback URL. A plain cancel stays a
 * cancel; an organization policy refusal becomes admin-blocked so the page can
 * say who has to act.
 */
export function classifyAdobeAuthorizeError(
  error: string | null,
  description: string | null,
): FrameioBlockedResult | "cancelled" | null {
  if (!error) return null;
  const text = `${error} ${description ?? ""}`.toLowerCase();
  if (
    /unauthorized_client|org(anization)?[ _]?(policy|restrict|block|not[ _]allowed)|admin|third[ _-]?party|not permitted|policy/.test(
      text,
    )
  ) {
    return "admin-blocked";
  }
  if (/entitle|not[ _]provisioned|no[ _]access[ _]to[ _]frame/.test(text)) {
    return "not-entitled";
  }
  return "cancelled";
}

export interface FrameioAccount {
  id: string;
  name: string | null;
}

export type FrameioAccountProbe =
  | {
      ok: true;
      accountLabel: string | null;
      accounts: FrameioAccount[];
    }
  | { ok: false; result: FrameioBlockedResult | "failed" };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Reads GET /v4/me and GET /v4/accounts with a fresh token. A 401 or 403 from
 * Frame.io after IMS already issued the token means the organization is not
 * entitled to the Frame.io API for this app, so the caller must not store a
 * connection that will never work.
 */
export async function probeFrameioAccount(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FrameioAccountProbe> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
  const me = await fetchImpl(`${FRAMEIO_API_BASE}/me`, { headers });
  if (me.status === 401 || me.status === 403) {
    // Frame.io's body says why (no V4 account, wrong region, scope); the
    // result code alone cannot tell those apart, so keep it in the logs.
    const detail = (await me.text().catch(() => "")).slice(0, 500);
    console.error("Frame.io /me refused the token", me.status, detail);
    return { ok: false, result: "not-entitled" };
  }
  if (!me.ok) return { ok: false, result: "failed" };
  const meBody = record(await me.json().catch(() => null));
  const user = record(meBody?.data) ?? meBody;

  const accountsResponse = await fetchImpl(`${FRAMEIO_API_BASE}/accounts`, {
    headers,
  });
  if (accountsResponse.status === 401 || accountsResponse.status === 403) {
    return { ok: false, result: "not-entitled" };
  }
  const accountsBody = accountsResponse.ok
    ? record(await accountsResponse.json().catch(() => null))
    : null;
  const rows = Array.isArray(accountsBody?.data) ? accountsBody.data : [];
  const accounts: FrameioAccount[] = rows
    .map(record)
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => ({
      id: text(row.id) ?? "",
      name: text(row.display_name) ?? text(row.name),
    }))
    .filter((account) => account.id);

  const person = text(user?.email) ?? text(user?.name);
  const accountName = accounts[0]?.name ?? null;
  const accountLabel =
    accountName && person
      ? `${accountName} (${person})`
      : (accountName ?? person);
  return { ok: true, accountLabel, accounts };
}

/*
 * Read-only V4 reads the Assistant uses. Each takes the access token and the
 * account id from the stored connection, and a fetch so tests can stub it.
 * Paths follow next.developer.frame.io/platform/api-reference: search is a
 * POST with a JSON body, every other read is a GET under the account.
 */

export class FrameioReadError extends Error {}

async function frameioRead(
  path: string,
  accessToken: string,
  fetchImpl: typeof fetch,
  init?: { method: "POST"; body: unknown },
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`${FRAMEIO_API_BASE}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...(init ? { "Content-Type": "application/json" } : {}),
    },
    ...(init ? { body: JSON.stringify(init.body) } : {}),
  });
  if (response.status === 401 || response.status === 403) {
    throw new FrameioReadError(
      "Frame.io refused the read. The workspace may need to reconnect Frame.io in Settings, Integrations.",
    );
  }
  if (response.status === 404) {
    throw new FrameioReadError("Frame.io could not find that item.");
  }
  if (!response.ok) {
    throw new FrameioReadError("Frame.io could not complete that read.");
  }
  return record(await response.json().catch(() => null)) ?? {};
}

function rows(body: Record<string, unknown>): Record<string, unknown>[] {
  const data = body.data;
  return (Array.isArray(data) ? data : [])
    .map(record)
    .filter((row): row is Record<string, unknown> => Boolean(row));
}

function seg(value: string): string {
  return encodeURIComponent(value.trim());
}

function personName(value: unknown): string | null {
  const person = record(value);
  return person ? (text(person.name) ?? text(person.email)) : null;
}

/** Frame.io returns metadata as a list of { field_definition_name, value }. */
function metadataFields(value: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const list = Array.isArray(value) ? value : [];
  for (const item of list) {
    const field = record(item);
    const name = text(field?.field_definition_name) ?? text(field?.name);
    if (!field || !name) continue;
    const raw = field.value;
    out[name] = Array.isArray(raw)
      ? raw.map((entry) => text(record(entry)?.display_name) ?? entry)
      : raw;
  }
  return out;
}

export interface FrameioSearchHit {
  id: string | null;
  type: string | null;
  name: string | null;
  projectId: string | null;
  viewUrl: string | null;
  updatedAt: string | null;
}

export async function searchFrameio(
  {
    accessToken,
    accountId,
    query,
    kind = "all",
    limit = 20,
  }: {
    accessToken: string;
    accountId: string;
    query: string;
    kind?: "all" | "files" | "projects";
    limit?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ results: FrameioSearchHit[] }> {
  const body = await frameioRead(
    `/accounts/${seg(accountId)}/search?page_size=${limit}`,
    accessToken,
    fetchImpl,
    {
      method: "POST",
      body: {
        engine: "lexical",
        query,
        filters: {
          files_and_version_stacks: kind !== "projects",
          folders: kind === "all",
          projects: kind !== "files",
        },
      },
    },
  );
  return {
    results: rows(body)
      .slice(0, limit)
      .map((row) => {
        // Each hit wraps the item in `result`; its own `type` says which kind
        // (file_result, folder_result, version_stack_result, project_result).
        const item = record(row.result) ?? row;
        const kindOfHit = text(row.type)?.replace(/_result$/, "") ?? null;
        return {
          id: text(item.id),
          type: kindOfHit ?? text(item.type),
          name: text(item.name),
          projectId: text(item.project_id),
          viewUrl: text(item.view_url),
          updatedAt: text(item.updated_at),
        };
      }),
  };
}

export async function readFrameioFileVersions(
  {
    accessToken,
    accountId,
    fileId,
  }: { accessToken: string; accountId: string; fileId: string },
  fetchImpl: typeof fetch = fetch,
) {
  const account = seg(accountId);
  const body = await frameioRead(
    `/accounts/${account}/files/${seg(fileId)}?include=metadata`,
    accessToken,
    fetchImpl,
  );
  const file = record(body.data) ?? body;
  const parentId = text(file.parent_id);
  let versions: Array<Record<string, unknown>> = [];
  let inVersionStack = false;
  if (parentId) {
    // parent_id names a folder or a version stack. Only a stack has children
    // worth calling versions, and a folder answers this path with an error.
    const stack = await frameioRead(
      `/accounts/${account}/version_stacks/${seg(parentId)}/children`,
      accessToken,
      fetchImpl,
    ).catch(() => null);
    if (stack) {
      inVersionStack = true;
      versions = rows(stack).map((row, index) => ({
        version: index + 1,
        id: text(row.id),
        name: text(row.name),
        mediaStatus: text(row.status),
        createdAt: text(row.created_at),
        viewUrl: text(row.view_url),
        isThisFile: text(row.id) === text(file.id),
      }));
    }
  }
  const statusNote =
    "mediaStatus is upload and transcode state; review status, when set, is under reviewFields.";
  return {
    id: text(file.id),
    name: text(file.name),
    projectId: text(file.project_id),
    mediaStatus: text(file.status),
    reviewFields: metadataFields(file.metadata),
    createdAt: text(file.created_at),
    updatedAt: text(file.updated_at),
    viewUrl: text(file.view_url),
    inVersionStack,
    versions,
    note: inVersionStack
      ? `Versions are listed in the order Frame.io returns them. ${statusNote}`
      : `This file is not in a version stack, so it has one version. ${statusNote}`,
  };
}

export async function listFrameioComments(
  {
    accessToken,
    accountId,
    fileId,
    limit = 100,
  }: { accessToken: string; accountId: string; fileId: string; limit?: number },
  fetchImpl: typeof fetch = fetch,
) {
  const body = await frameioRead(
    `/accounts/${seg(accountId)}/files/${seg(fileId)}/comments?include=owner&timestamp_as_timecode=true&sort=created_at_asc&page_size=${limit}`,
    accessToken,
    fetchImpl,
  );
  return {
    fileId,
    comments: rows(body).map((row) => ({
      id: text(row.id),
      timecode:
        typeof row.timestamp === "string" || typeof row.timestamp === "number"
          ? String(row.timestamp)
          : null,
      author: personName(row.owner),
      text: text(row.text),
      createdAt: text(row.created_at),
      completed: Boolean(text(row.completed_at)),
    })),
  };
}

export async function listFrameioShares(
  {
    accessToken,
    accountId,
    projectId,
    limit = 50,
  }: {
    accessToken: string;
    accountId: string;
    projectId: string;
    limit?: number;
  },
  fetchImpl: typeof fetch = fetch,
) {
  const body = await frameioRead(
    `/accounts/${seg(accountId)}/projects/${seg(projectId)}/shares?sort=created_at_desc&page_size=${limit}`,
    accessToken,
    fetchImpl,
  );
  return {
    projectId,
    shares: rows(body).map((row) => ({
      id: text(row.id),
      name: text(row.name),
      url: text(row.short_url),
      enabled: row.enabled === true,
      access: text(row.access),
      expiresAt: text(row.expiration),
      lastViewedAt: text(row.last_viewed_at),
      createdAt: text(row.created_at),
    })),
  };
}
