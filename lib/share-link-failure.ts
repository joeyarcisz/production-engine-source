/**
 * A closed job's 409 already carries the way out ("reopen it"), but the
 * share panel replaced every non-ok answer with a generic line and threw
 * that reason away. This is the one place that decides what the panel shows
 * for a failed create: on a closed job it is the server's own sentence, and
 * for every other failure it stays the generic one.
 */

export const SHARE_LINK_NOT_CREATED =
  "The share link was not created. Nothing has been shared.";

/**
 * The same sentence the share routes return on a closed job
 * (lib/wrap-access.ts's `closedProjectRefusal`, with the action
 * "issue a new share link" passed from lib/share-route-handler.ts).
 * tests/platform/share-panel-closed-job-reason.test.ts holds this equal to
 * both of those source files.
 */
export const CLOSED_JOB_SHARE_REFUSAL =
  "Project is closed. Reopen it to issue a new share link.";

export async function shareLinkCreateFailure(res: Response): Promise<string> {
  if (res.status !== 409) return SHARE_LINK_NOT_CREATED;
  try {
    const body: unknown = await res.json();
    const error =
      typeof body === "object" && body !== null && "error" in body
        ? body.error
        : undefined;
    return typeof error === "string" && error.trim()
      ? error
      : SHARE_LINK_NOT_CREATED;
  } catch {
    return SHARE_LINK_NOT_CREATED;
  }
}
