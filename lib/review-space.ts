import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { ReviewStatus } from "@prisma/client";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

/**
 * The review space: versions of a deliverable, timecoded notes on a version,
 * and the no-account link a client reviews through.
 *
 * Everything here is pure, so the team routes, the public routes and the two
 * players share one set of rules. Time is integer milliseconds end to end.
 * A frame number is derived, never stored, because the frame rate is what the
 * uploader declared and can be corrected later without rewriting notes.
 */

export const REVIEW_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;

export const REVIEW_FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

export const REVIEW_NOTE_MAX_LENGTH = 4000;

export const REVIEW_DECISION_LABELS: Record<ReviewStatus, string> = {
  PENDING: "Awaiting review",
  APPROVED: "Approved",
  REVISION_REQUESTED: "Changes requested",
};

/**
 * A cut hosted somewhere else (Vimeo, YouTube, any https page) instead of
 * uploaded. It is a version like any other, stored with this content type and
 * the link in blobUrl. The room cannot read the time from another site's
 * player, so notes on a link cut are general notes with no timecode.
 */
export const REVIEW_LINK_CONTENT_TYPE = "text/x-review-link";

export type ReviewExternalCut =
  | { kind: "vimeo" | "youtube"; url: string; embedUrl: string }
  | { kind: "link"; url: string };

const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);

/**
 * Reads a pasted link by its host, never by a substring, because the result
 * decides what the page puts in an iframe. Only https is accepted. Vimeo and
 * YouTube get an embed on the two hosts the CSP frames; anything else is
 * shown as a link that opens in a new tab.
 */
export function parseReviewExternalLink(raw: unknown): ReviewExternalCut | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();

  if (VIMEO_HOSTS.has(host)) {
    // An unlisted video carries a privacy hash (vimeo.com/123/abc or ?h=abc)
    // that the embed needs, or the player refuses to play it.
    const match = url.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?\/?$/);
    const id = match?.[1];
    const hash = match?.[2] ?? url.searchParams.get("h");
    if (id) {
      const h = hash && /^[0-9a-f]{4,40}$/.test(hash) ? `?h=${hash}` : "";
      return { kind: "vimeo", url: url.toString(), embedUrl: `https://player.vimeo.com/video/${id}${h}` };
    }
  }
  if (YOUTUBE_HOSTS.has(host) || host === "youtu.be") {
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1).split("/")[0]
        : url.pathname === "/watch"
          ? url.searchParams.get("v")
          : url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1];
    if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
      return { kind: "youtube", url: url.toString(), embedUrl: `https://www.youtube.com/embed/${id}` };
    }
  }
  return { kind: "link", url: url.toString() };
}

export function isReviewLinkContentType(value: unknown): boolean {
  return value === REVIEW_LINK_CONTENT_TYPE;
}

export function isReviewVideoType(value: unknown): value is (typeof REVIEW_VIDEO_TYPES)[number] {
  return typeof value === "string" && (REVIEW_VIDEO_TYPES as readonly string[]).includes(value);
}

export function isReviewFrameRate(value: unknown): value is number {
  return typeof value === "number" && (REVIEW_FRAME_RATES as readonly number[]).includes(value);
}

/** Whole frames elapsed at timeMs. Rounds to the nearest frame, so a note made
 * on a paused frame reads the same number the player showed. */
export function frameAt(timeMs: number, frameRate: number): number {
  return Math.round((timeMs / 1000) * frameRate);
}

/** HH:MM:SS:FF, non-drop. 29.97 and 59.94 count frames at the rounded rate,
 * which is how a non-drop timecode display behaves. */
export function formatTimecode(timeMs: number, frameRate: number): string {
  const base = Math.round(frameRate);
  const total = frameAt(Math.max(0, timeMs), frameRate);
  const ff = total % base;
  const seconds = Math.floor(total / base);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}:${pad(ff)}`;
}

/* ------------------------------------------------------------------ */
/* Annotations                                                         */
/* ------------------------------------------------------------------ */

export const ANNOTATION_TOOLS = ["arrow", "line", "rect", "pen"] as const;
export const ANNOTATION_COLORS = ["#e5484d", "#f5d90a", "#46a758", "#0091ff"] as const;
const MAX_SHAPES = 40;
const MAX_POINTS = 600;

export interface AnnotationShape {
  tool: (typeof ANNOTATION_TOOLS)[number];
  color: (typeof ANNOTATION_COLORS)[number];
  /** Normalized to 0..1 of the video frame. arrow, line and rect carry exactly two points. */
  points: [number, number][];
}

/**
 * Accepts only what the player can draw. Returns null for anything else, so a
 * route can answer 400 instead of storing a shape the viewer will choke on.
 */
export function parseAnnotation(value: unknown): AnnotationShape[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_SHAPES) return null;
  const shapes: AnnotationShape[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const { tool, color, points } = raw as Record<string, unknown>;
    if (!(ANNOTATION_TOOLS as readonly unknown[]).includes(tool)) return null;
    if (!(ANNOTATION_COLORS as readonly unknown[]).includes(color)) return null;
    if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS) return null;
    if (tool !== "pen" && points.length !== 2) return null;
    const clean: [number, number][] = [];
    for (const p of points) {
      if (!Array.isArray(p) || p.length !== 2) return null;
      const [x, y] = p;
      if (typeof x !== "number" || typeof y !== "number") return null;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
      clean.push([Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
    }
    shapes.push({ tool: tool as AnnotationShape["tool"], color: color as AnnotationShape["color"], points: clean });
  }
  return shapes;
}

/* ------------------------------------------------------------------ */
/* Note input                                                          */
/* ------------------------------------------------------------------ */

export interface ReviewNoteInput {
  body: string;
  timeMs: number | null;
  endTimeMs: number | null;
  annotation: AnnotationShape[] | null;
  parentId: string | null;
  internal: boolean;
}

export type ParsedNote = { ok: true; note: ReviewNoteInput } | { ok: false; error: string };

/**
 * One parser for the team route and the public route. `durationMs` bounds the
 * timecode when the version knows its length. The public route passes
 * allowInternal false, so a client can never mark a note internal.
 */
export function parseReviewNoteInput(
  body: unknown,
  opts: { durationMs: number | null; allowInternal: boolean },
): ParsedNote {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the note as JSON." };
  const b = body as Record<string, unknown>;
  const text = typeof b.body === "string" ? b.body.trim() : "";
  if (!text) return { ok: false, error: "Write the note before saving it." };
  if (text.length > REVIEW_NOTE_MAX_LENGTH) {
    return { ok: false, error: `Keep a note under ${REVIEW_NOTE_MAX_LENGTH} characters.` };
  }
  const time = parseTime(b.timeMs, opts.durationMs);
  if (time === false) return { ok: false, error: "That timecode is outside this version." };
  const end = parseTime(b.endTimeMs, opts.durationMs);
  if (end === false) return { ok: false, error: "That range ends outside this version." };
  if (end !== null && (time === null || end <= time)) {
    return { ok: false, error: "A range has to end after it starts." };
  }
  let annotation: AnnotationShape[] | null = null;
  if (b.annotation !== undefined && b.annotation !== null) {
    annotation = parseAnnotation(b.annotation);
    if (!annotation) return { ok: false, error: "That drawing could not be read." };
    if (time === null) return { ok: false, error: "A drawing has to sit on a frame." };
  }
  const parentId = typeof b.parentId === "string" && b.parentId ? b.parentId : null;
  if (parentId && (annotation || end !== null)) {
    return { ok: false, error: "A reply is text only." };
  }
  return {
    ok: true,
    note: {
      body: text,
      timeMs: parentId ? null : time,
      endTimeMs: parentId ? null : end,
      annotation,
      parentId,
      internal: opts.allowInternal && b.internal === true,
    },
  };
}

function parseTime(value: unknown, durationMs: number | null): number | null | false {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return false;
  // One second of slack: a declared duration and the decoder's last frame rarely agree exactly.
  if (durationMs !== null && value > durationMs + 1000) return false;
  return value;
}

/* ------------------------------------------------------------------ */
/* Review link state                                                   */
/* ------------------------------------------------------------------ */

export type ReviewLinkState = "draft" | "live" | "expired" | "revoked";

/** The one place link liveness is decided. A link that was never published is
 * a draft, and a draft answers like a link that does not exist. */
export function reviewLinkState(
  link: { publishedAt: Date | null; expiresAt: Date | null; revokedAt: Date | null },
  now: Date = new Date(),
): ReviewLinkState {
  if (link.revokedAt) return "revoked";
  if (!link.publishedAt) return "draft";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "live";
}

export const REVIEW_LINK_STATE_LABELS: Record<ReviewLinkState, string> = {
  draft: "Draft, not shared",
  live: "Live",
  expired: "Expired",
  revoked: "Turned off",
};

/** The sentence shown before publishing, so nobody shares more than they meant to. */
export function describeReviewLinkAccess(link: {
  allowComments: boolean;
  allowDownload: boolean;
  hasPassphrase: boolean;
  expiresAt: Date | null;
}): string {
  const who = link.hasPassphrase ? "Anyone with the link and the passphrase" : "Anyone with the link";
  const can = ["watch every version"];
  if (link.allowComments) can.push("leave notes and approve or request changes");
  if (link.allowDownload) can.push("download the file");
  const list = can.length === 1 ? can[0] : `${can.slice(0, -1).join(", ")} and ${can[can.length - 1]}`;
  const until = link.expiresAt ? ` until ${link.expiresAt.toISOString().slice(0, 10)}` : "";
  return `${who} can ${list}${until}.`;
}

/* ------------------------------------------------------------------ */
/* Passphrase + reviewer session                                       */
/* ------------------------------------------------------------------ */

export function hashReviewPassphrase(passphrase: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(passphrase, salt, 32).toString("hex")}`;
}

export async function verifyReviewPassphrase(passphrase: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length === 0) return false;
  const actual = await scryptAsync(passphrase, Buffer.from(saltHex, "hex"), expected.length);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(expected, actual);
}

/**
 * What the browser keeps after the passphrase is accepted. It is derived from
 * the stored hash, so changing or clearing the passphrase logs every reviewer
 * out, and it is useless on any other link.
 */
export function reviewPassphraseProof(token: string, passphraseHash: string): string {
  return createHash("sha256").update(`${token}:${passphraseHash}`).digest("hex");
}

/* ------------------------------------------------------------------ */
/* Carry forward                                                       */
/* ------------------------------------------------------------------ */

export interface CarryCandidate {
  id: string;
  parentId: string | null;
  resolvedAt: Date | null;
  timeMs: number | null;
  endTimeMs: number | null;
  body: string;
  annotation: unknown;
  authorKind: "TEAM" | "CLIENT";
  authorName: string;
  internal: boolean;
}

/**
 * The notes a new version inherits: every unresolved top-level note on the
 * version before it, clamped to the new length. Replies and resolved notes
 * stay behind. Drawings are dropped, because the picture under them changed.
 */
export function notesToCarryForward(previous: CarryCandidate[], newDurationMs: number | null) {
  return previous
    .filter((n) => !n.parentId && !n.resolvedAt)
    .map((n) => {
      const clamp = (t: number | null) =>
        t === null ? null : newDurationMs === null ? t : Math.min(t, newDurationMs);
      const timeMs = clamp(n.timeMs);
      const endTimeMs = clamp(n.endTimeMs);
      return {
        carriedFromNoteId: n.id,
        timeMs,
        endTimeMs: endTimeMs !== null && timeMs !== null && endTimeMs > timeMs ? endTimeMs : null,
        body: n.body,
        authorKind: n.authorKind,
        authorName: n.authorName,
        internal: n.internal,
      };
    });
}
