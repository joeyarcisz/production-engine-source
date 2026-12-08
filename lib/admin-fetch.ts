export class AdminFetchError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "AdminFetchError";
    this.status = status;
    this.body = body;
  }
}

async function parseResponseBody(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return response.text().catch(() => "");
  }
  return response.json().catch(() => null);
}

function messageFromBody(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  // Non-JSON bodies (HTML error pages, proxy text) are never user copy;
  // fall through to the caller's authored fallback. The raw body stays
  // available on AdminFetchError.body for debugging.
  return fallback;
}

export async function adminJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallback = "Admin request failed",
): Promise<T> {
  const response = await fetch(input, init);
  const body = await parseResponseBody(response);

  if (!response.ok) {
    throw new AdminFetchError(messageFromBody(body, fallback), response.status, body);
  }

  return body as T;
}

export async function adminOk(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallback = "Admin request failed",
): Promise<void> {
  await adminJson<unknown>(input, init, fallback);
}

/**
 * Copy to show for a caught admin-request failure. AdminFetchError messages
 * are authored (server `error` field or the caller's fallback, never raw
 * response text); anything else is a network/runtime exception whose message
 * must not render, so the fallback shows instead.
 */
export function adminErrorMessage(
  err: unknown,
  fallback = "We could not reach the server. Check your connection and try again.",
): string {
  return err instanceof AdminFetchError ? err.message : fallback;
}
