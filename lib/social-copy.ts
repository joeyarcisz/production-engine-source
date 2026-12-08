import { SITE_URL } from "@/lib/seo";

/**
 * Preparing social copy for posting. Copy only, no network, no credentials.
 *
 * ── What this is not ──
 * The donor's lib/social.ts also carries postToTwitter, postToLinkedIn and
 * postToInstagramWithImage, which publish through one company's env-var access
 * tokens. Those do not port: in PE every workspace shares this deployment, so a
 * tenant pressing "Post to X" would publish to whoever owns X_ACCESS_TOKEN.
 * app/api/blog/social/[platform]/route.ts already records that decision and
 * answers with an explicit not-configured response until tenant-owned
 * credentials exist. What DOES port is the part that never needed a
 * credential: deciding what the post should say and whether it fits.
 *
 * That half is worth having on its own. The blog manager shows a distribution
 * kit for a producer to copy by hand, and until now it showed it with no
 * indication that a 340-character option will be refused by X, or that the
 * canonical link is missing from it entirely.
 *
 * Pure and import-light on purpose: the manager is a client component.
 */

const TWEET_MAX_LENGTH = 280;
const TWEET_SHORTEN_SUFFIX = "...";

export interface PreparedTweet {
  /** What should actually be posted. */
  text: string;
  originalText: string;
  /** True when `text` differs from the author's copy by more than whitespace. */
  wasShortened: boolean;
  originalLength: number;
  length: number;
  limit: number;
  /** Present only when shortened, for showing the producer what happened. */
  message?: string;
}

/**
 * Cut to `maxLength` without splitting a word or leaving dangling punctuation,
 * so a truncated tweet ends on a whole word rather than mid-syllable.
 */
function truncateAtWordBoundary(text: string, maxLength: number): string {
  const cut = text.slice(0, Math.max(0, maxLength)).trimEnd();
  const finalWordStart = cut.search(/\s+\S*$/);
  const wordSafeCut =
    finalWordStart > 0 ? cut.slice(0, finalWordStart).trimEnd() : cut;
  return wordSafeCut.replace(/[.,;:!?]+$/, "");
}

/**
 * Fit copy to X's character limit.
 *
 * A trailing URL is treated as load-bearing and preserved whole: the link is
 * the entire point of a blog announcement, and truncating into it produces a
 * dead URL rather than a shorter post. The prose in front of it absorbs the
 * cut instead.
 *
 * Whitespace is normalized first, which alone brings some copy back under the
 * limit: that case still reports `wasShortened`, because the posted text is
 * not byte-identical to what the author wrote and the producer should see that.
 */
export function prepareTweetForPosting(
  text: string,
  limit = TWEET_MAX_LENGTH,
): PreparedTweet {
  const originalText = text;
  const originalLength = text.length;
  const normalized = text.replace(/\s+/g, " ").trim();

  if (normalized.length <= limit) {
    const wasShortened = originalLength > limit;
    const result: PreparedTweet = {
      text: normalized,
      originalText,
      wasShortened,
      originalLength,
      length: normalized.length,
      limit,
    };
    if (wasShortened) {
      result.message = `X copy was shortened from ${originalLength} to ${normalized.length} characters before posting.`;
    }
    return result;
  }

  const trailingUrl = normalized.match(/https?:\/\/\S+$/)?.[0] ?? null;
  let shortened: string;

  if (trailingUrl) {
    const suffix = `${TWEET_SHORTEN_SUFFIX} ${trailingUrl}`;
    const budget = limit - suffix.length;
    const copyWithoutUrl = normalized.slice(0, -trailingUrl.length).trimEnd();
    // A URL longer than the whole limit cannot be preserved. Keep its tail so
    // the post is at least recognizable rather than emitting a negative slice.
    shortened =
      budget > 0
        ? `${truncateAtWordBoundary(copyWithoutUrl, budget)}${suffix}`
        : `${TWEET_SHORTEN_SUFFIX}${trailingUrl.slice(
            Math.max(
              0,
              trailingUrl.length - (limit - TWEET_SHORTEN_SUFFIX.length),
            ),
          )}`;
  } else {
    const budget = limit - TWEET_SHORTEN_SUFFIX.length;
    shortened = `${truncateAtWordBoundary(normalized, budget)}${TWEET_SHORTEN_SUFFIX}`;
  }

  if (shortened.length > limit) {
    shortened = `${shortened
      .slice(0, limit - TWEET_SHORTEN_SUFFIX.length)
      .trimEnd()}${TWEET_SHORTEN_SUFFIX}`;
  }

  return {
    text: shortened,
    originalText,
    wasShortened: true,
    originalLength,
    length: shortened.length,
    limit,
    message: `X copy was shortened from ${originalLength} to ${shortened.length} characters before posting.`,
  };
}

/**
 * Any link to this site's own blog or home page, so a stale or approximate one
 * written into the copy can be swapped for the real post URL.
 *
 * The donor hardcodes its own domain here. PE reads it from SITE_URL, and the
 * host is escaped before it goes into the pattern: it is a build-time constant
 * today, but a regex assembled from a configured string should not depend on
 * that staying true.
 */
function siteUrlPattern(): RegExp {
  const host = new URL(SITE_URL).host.replace(/^www\./, "");
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `\\b(?:https?://)?(?:www\\.)?${escaped}(?:/blog(?:/[a-z0-9-]+)*)?/?(?=[\\s)\\].,;:!?]|$)`,
    "gi",
  );
}

/**
 * Guarantee the copy points at the post.
 *
 * A link to this site anywhere in the text is rewritten to the canonical URL:
 * distribution copy is often drafted before the slug is final, and a link to
 * the wrong post is worse than none. When there is no such link, the canonical
 * URL is appended instead, so the announcement is never published without a way
 * to reach what it announces.
 */
export function ensureCanonicalBlogPostUrl(
  text: string,
  canonicalUrl: string,
): string {
  const source = text.trim();
  let replaced = false;
  const withCanonicalUrl = source.replace(siteUrlPattern(), () => {
    replaced = true;
    return canonicalUrl;
  });
  return replaced
    ? withCanonicalUrl.replace(/\s+/g, " ").trim()
    : `${source} ${canonicalUrl}`.replace(/\s+/g, " ").trim();
}

/**
 * Blog announcement copy, canonically linked and fitted to the limit, in that
 * order. The order matters: appending the URL after fitting would push the post
 * back over.
 *
 * `canonicalUrl` is passed in rather than built here because a PE blog URL
 * carries the workspace (lib/blog-links.ts) and this module has no tenant.
 */
export function prepareBlogTweetForPosting(
  text: string,
  canonicalUrl: string,
  limit = TWEET_MAX_LENGTH,
): PreparedTweet {
  return prepareTweetForPosting(
    ensureCanonicalBlogPostUrl(text, canonicalUrl),
    limit,
  );
}
