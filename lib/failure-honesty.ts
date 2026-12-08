/**
 * Where a failed request has to speak, and where it may stay quiet.
 *
 * THE DEFECT THIS EXISTS TO CLOSE
 * Client components across the app caught a fetch rejection, wrote
 * `// silently fail`, and left React state at its initial value. The rendered
 * result of a 500, a 401, an expired session, and a dropped connection was
 * byte-identical to the rendered result of a healthy empty workspace. On
 * app/app/production/talent-callsheets/TalentCallSheetsClient.tsx the comment
 * said so out loud: "Silently fail: table stays empty". A producer whose call
 * sheets failed to load read "No talent call sheets found." and had no way to
 * tell that from their call sheets being gone.
 *
 * THE LINE, DECIDED ONCE
 * Three classes, three treatments. The class is decided by what the producer
 * can do about it, not by which API failed.
 *
 * 1. A FAILED LOAD that fills a region the producer is looking at.
 *    Inline notice inside that region, carrying a retry. Never a toast, never
 *    a modal, never a full-page error: the rest of the page is still true and
 *    still usable, and a toast for a load is gone before the producer looks up.
 *    The notice REPLACES the empty state. It must not be styled like it.
 *    Use LoadFailureNotice from components/app/LoadFailureNotice.
 *
 * 2. A FAILED WRITE the producer asked for by clicking, typing, or dragging.
 *    toast.error, matching how the app already reports successful writes. The
 *    producer is present, they authored the intent, and the app must not let
 *    them walk away believing it landed. When local state was updated
 *    optimistically BEFORE the write, the revert is not optional and is not
 *    sufficient on its own: revert AND toast, because a silent revert reads as
 *    a mis-click rather than as a failure.
 *
 * 3. A BEST-EFFORT CALL whose result the producer never sees, or which is
 *    re-run on a timer and still has a last-good value on screen.
 *    Stay silent, and say why in a comment at the site. A producer mid-shoot
 *    does not need a toast every time a background poll misses. The line:
 *
 *      A repeating background refresh that ALREADY HAS a good value on screen
 *      may fail quietly. The same refresh with nothing to show has not
 *      refreshed anything, it has failed to load, and it takes rule 1.
 *
 *    "Best-effort" is a claim about consequence, not a synonym for
 *    inconvenient. If the producer would act differently knowing it failed,
 *    it is not best-effort.
 *
 * WHAT DOES NOT COUNT AS A REQUEST FAILURE
 * localStorage, clipboard, Intl and Date parsing, and JSON body-parse
 * fallbacks are not covered here. They fail without the server being involved
 * and their existing fallbacks are correct.
 *
 * A non-ok RESPONSE is a failure. Several sites only guarded the throw
 * (`try { const res = await fetch(...); if (res.ok) setRows(...) } catch {}`),
 * so a 500 skipped the catch entirely and left state untouched with no error
 * anywhere. Check the status.
 */

import { AdminFetchError } from "./admin-fetch";
import { ApiMessageError } from "./safe-error";

/**
 * Status label for a failed load. Deliberately a Title Case noun phrase and
 * not a colour: the paper and dark themes both render the notice in a muted
 * red, and neither theme may be the only thing carrying the meaning.
 */
export const LOAD_FAILURE_LABEL = "Not Loaded";

/**
 * The sentence that separates a failed load from an empty workspace. This is
 * the whole point of the component; keep it in one place so it cannot drift
 * into sounding like the onboarding empty states, which are load-bearing copy
 * for a brand-new tenant and are not touched by this change.
 */
export const LOAD_FAILURE_DISTINCTION =
  "This is a failed request, not an empty workspace. Nothing was deleted.";

/** "talent call sheets" -> "Talent call sheets could not be loaded." */
export function loadFailureSentence(what: string): string {
  const trimmed = what.trim();
  const opener = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return `${opener} could not be loaded.`;
}

/**
 * Copy for a caught load failure. Authored API messages (AdminFetchError from
 * lib/admin-fetch, ApiMessageError from lib/safe-error) are written for
 * display and pass through. Anything else is a raw runtime message such as
 * "Failed to fetch" and must not reach a producer or a client, so the caller's
 * sentence shows instead.
 */
export function loadFailureMessage(err: unknown, what: string): string {
  if (err instanceof AdminFetchError || err instanceof ApiMessageError) {
    const message = err.message.trim();
    if (message) return message;
  }
  return loadFailureSentence(what);
}
