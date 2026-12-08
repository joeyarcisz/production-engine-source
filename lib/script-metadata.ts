/**
 * Lightweight parsing for script content.
 *
 * Used by ScriptWorkspace (client-side preview as the producer types) and by
 * the PATCH route (canonical recompute on save). The heuristics are simple on
 * purpose: commercial scripts on this codebase are short and not formatted to
 * Final Draft conventions, so a strict parser would underfit. These numbers
 * are estimates, not commitments.
 */

export interface ScriptMetadata {
  pageCount: number | null;
  runtimeSeconds: number | null;
  speakingRoleCount: number | null;
  locationCount: number | null;
  voNeeded: boolean;
  shootDaysInferred: number | null;
}

const SPEAKING_ROLE_RE = /^([A-Z][A-Z0-9 .'\-]{1,40}):\s/;
const LOCATION_HEADING_RE = /^(INT|EXT)\.\s+(.+?)(?:\s+\-\s+|$)/;
const VO_HINT_RE = /\b(V\.O\.|VO:|VOICE\s*OVER|VOICEOVER)\b/i;
const WORDS_PER_PAGE = 220;
const SECONDS_PER_PAGE = 6;
const PAGES_PER_SHOOT_DAY = 5;

export function computeScriptMetadata(content: string | null | undefined): ScriptMetadata {
  if (!content || !content.trim()) {
    return {
      pageCount: null,
      runtimeSeconds: null,
      speakingRoleCount: null,
      locationCount: null,
      voNeeded: false,
      shootDaysInferred: null,
    };
  }

  const lines = content.split(/\r?\n/);
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  const pageCount = Math.max(1, Math.ceil(words / WORDS_PER_PAGE));

  const roles = new Set<string>();
  const locations = new Set<string>();
  let voNeeded = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const roleMatch = line.match(SPEAKING_ROLE_RE);
    if (roleMatch) {
      roles.add(roleMatch[1].trim());
    }

    const locationMatch = line.match(LOCATION_HEADING_RE);
    if (locationMatch) {
      const key = `${locationMatch[1]}|${locationMatch[2].trim().toUpperCase()}`;
      locations.add(key);
    }

    if (!voNeeded && VO_HINT_RE.test(line)) {
      voNeeded = true;
    }
  }

  return {
    pageCount,
    runtimeSeconds: pageCount * SECONDS_PER_PAGE,
    speakingRoleCount: roles.size,
    locationCount: locations.size,
    voNeeded,
    shootDaysInferred: Math.max(1, Math.ceil(pageCount / PAGES_PER_SHOOT_DAY)),
  };
}

export function formatScriptMetadataLine(meta: ScriptMetadata): string {
  if (meta.pageCount == null) return "";
  const parts = [
    `${meta.pageCount} ${meta.pageCount === 1 ? "page" : "pages"}`,
    `~${meta.runtimeSeconds}s runtime`,
    `${meta.speakingRoleCount ?? 0} ${meta.speakingRoleCount === 1 ? "role" : "roles"}`,
    `${meta.locationCount ?? 0} ${meta.locationCount === 1 ? "location" : "locations"}`,
    `~${meta.shootDaysInferred} ${meta.shootDaysInferred === 1 ? "shoot day" : "shoot days"}`,
  ];
  return parts.join(" · ");
}
