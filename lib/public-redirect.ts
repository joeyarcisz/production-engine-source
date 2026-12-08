/**
 * Redirecting a public form back to its own page, on its own origin.
 *
 * `new URL(path, request.url)` looks harmless and is not. `request.url` is
 * whatever host Next inferred for the request, and that is not reliably the
 * origin the browser is actually on: behind a proxy, on a preview alias, or
 * simply where the runtime resolves `localhost` for a caller that arrived at
 * `127.0.0.1`, the redirect lands on a DIFFERENT origin than the page that
 * submitted the form.
 *
 * With no CSP that is invisible, because the browser follows it anyway. Under
 * `form-action 'self'` it is fatal and silent: Chrome enforces form-action
 * across the redirect, refuses the navigation, and leaves the client sitting on
 * the unchanged page. The server has already recorded the decision. So a client
 * approves an estimate, the approval is stored, the confirmation never renders,
 * and they click again. That is what this app's own e2e caught the first time a
 * CSP was added.
 *
 * A relative Location cannot cross origins, so the class of bug is removed
 * rather than patched. RFC 7231 permits a relative reference in Location and
 * every browser resolves it against the request URL.
 */
import { NextResponse } from "next/server";

/**
 * A 303 back to `path` with `params` appended.
 *
 * 303 specifically: the caller is a POST, and 303 is what turns the follow-up
 * into a GET so a reload does not resubmit the decision.
 */
export function sameOriginRedirect(
  path: string,
  params: Record<string, string> = {},
): NextResponse {
  const query = new URLSearchParams(params).toString();
  return new NextResponse(null, {
    status: 303,
    headers: { Location: query ? `${path}?${query}` : path },
  });
}
