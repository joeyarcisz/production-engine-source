/**
 * How this session arrived, frozen at the landing and carried to the
 * conversion.
 *
 * `captureGrowthEvent` read `window.location.search` at the moment of each
 * event. That works for the landing view and for nothing after it. A visitor
 * arrives on `/?utm_source=linkedin&utm_campaign=launch`, reads `/pricing`,
 * and signs up on `/signup`, and those last two URLs carry no `utm_*` at all.
 * So `growth_landing_view` knew the campaign and `trial_signup_handoff` and
 * `payment_handoff` did not: the events worth paying for were the ones with no
 * attribution on them. Campaign landings were countable, campaign conversions
 * were not.
 *
 * `lib/analytics-events.ts` has documented these dimensions as "set by
 * lib/analytics-utm.ts on the first event of a session" since it was written.
 * This is that file.
 *
 * sessionStorage, not localStorage, and that is the point rather than a
 * detail. A new browser session is a new attribution surface, which is how ad
 * platforms reason about last touch, and it keeps this inside the privacy
 * posture the analytics init already sets: `disable_persistence: true`,
 * `person_profiles: "never"`, no cookie, nothing that survives the tab. The
 * snapshot holds a landing path, a referrer, campaign labels, and click ids.
 * It holds nothing about who the visitor is.
 *
 * Also captures `gclid` and `fbclid`. Both are declared in EventProperties and
 * neither was ever read; they are what Google and Meta match on when importing
 * a conversion, so without them a conversion cannot be handed back to the ad
 * platform that produced it.
 */
import { readUtmAttribution, type UtmAttribution } from "@/lib/growth-attribution";

const STORAGE_KEY = "pe_session_attribution_v1";

/** Ad-platform click identifiers, matched on when importing a conversion. */
const CLICK_ID_KEYS = ["gclid", "fbclid"] as const;
type ClickIdKey = (typeof CLICK_ID_KEYS)[number];

const MAX_VALUE_LENGTH = 200;

export type SessionAttribution = UtmAttribution &
  Partial<Record<ClickIdKey, string>> & {
    /** Path the session started on, without its query string. */
    landing_path: string;
    /** Referring host, or "direct". Host only: a full referrer URL can carry
     *  the previous site's own query string, which is somebody else's data. */
    referrer_host: string;
  };

function clean(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().slice(0, MAX_VALUE_LENGTH);
  return normalized || undefined;
}

function referrerHost(referrer: string): string {
  if (!referrer) return "direct";
  try {
    return new URL(referrer).host || "direct";
  } catch {
    return "invalid";
  }
}

/**
 * Read the frozen snapshot, or null.
 *
 * Every storage access is guarded. sessionStorage throws rather than returning
 * null when a browser blocks it (Safari in lockdown, a cookie-blocking
 * extension), and analytics must never be the reason a page fails to render.
 */
export function readSessionAttribution(): SessionAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as SessionAttribution;
  } catch {
    return null;
  }
}

/**
 * Freeze how this session arrived, once.
 *
 * Idempotent by design: the first public page of the session wins, and every
 * later call returns that same snapshot. Re-snapshotting on a later page would
 * overwrite the campaign that brought the visitor with whatever the current URL
 * happens to be, which is the behaviour this module exists to remove.
 *
 * Returns the snapshot in play, so a caller can spread it directly.
 */
export function captureSessionAttribution(): SessionAttribution | null {
  if (typeof window === "undefined") return null;

  const existing = readSessionAttribution();
  if (existing) return existing;

  const search = window.location.search;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  const clickIds: Partial<Record<ClickIdKey, string>> = {};
  for (const key of CLICK_ID_KEYS) {
    const value = clean(params.get(key));
    if (value) clickIds[key] = value;
  }

  const snapshot: SessionAttribution = {
    ...readUtmAttribution(search),
    ...clickIds,
    landing_path: window.location.pathname,
    referrer_host: referrerHost(document.referrer),
  };

  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage blocked. The snapshot is still returned, so the event being
    // captured right now carries attribution; only the carry-forward is lost.
    // A session that measures its landing and not its conversion is what this
    // module was written to fix, but it beats dropping the event.
  }
  return snapshot;
}
