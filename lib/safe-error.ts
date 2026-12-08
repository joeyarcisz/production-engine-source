// User-facing copy for failures in client components.
//
// Raw exception text (err.message from fetch/runtime errors) must never
// render in the UI: it surfaces browser internals ("Failed to fetch",
// "Load failed") and implementation detail to clients and crew. Strings
// our own API routes put in the `error` field are written for display
// and are safe to pass through.

export const NETWORK_ERROR_MESSAGE =
  "We could not reach the server. Check your connection and try again.";

/** Marks a message that came from an API response body and is safe to render. */
export class ApiMessageError extends Error {}

/** Read the authored `error` string from an API response, else the fallback. */
export async function readApiError(
  res: Response,
  fallback: string,
): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  const message = typeof body?.error === "string" ? body.error.trim() : "";
  return message || fallback;
}

/**
 * Copy to show for a caught failure. Authored API messages (thrown as
 * ApiMessageError) render as-is; anything else renders the fallback,
 * never err.message.
 */
export function displayErrorMessage(
  err: unknown,
  fallback: string = NETWORK_ERROR_MESSAGE,
): string {
  return err instanceof ApiMessageError ? err.message : fallback;
}
