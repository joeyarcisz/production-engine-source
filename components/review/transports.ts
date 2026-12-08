import type { NewNote, ReviewNoteView, ReviewPayload, ReviewTransport, TransportResult } from "./types";

/**
 * The three ways into the review room. Both turn every failure into a sentence,
 * so the room never has to guess what a status code meant.
 */

const OFFLINE = "The connection dropped. Check it and try again.";

async function call<T>(
  url: string,
  init: RequestInit | undefined,
  pick: (json: unknown) => T,
  fallback: string,
): Promise<TransportResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    return { ok: false, error: OFFLINE };
  }
  const json: unknown = await res.json().catch(() => null);
  if (res.ok) {
    return { ok: true, value: pick(json) };
  } else {
    const message =
      json && typeof json === "object" && typeof (json as { error?: unknown }).error === "string"
        ? (json as { error: string }).error
        : fallback;
    return { ok: false, error: message };
  }
}

function post(body: unknown, method = "POST"): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

const nothing = () => undefined;

/** The team hears when their approval drafted an invoice. Only the team transport reads this. */
function draftedInvoices(json: unknown): string | undefined {
  const released = (json as { released?: unknown } | null)?.released;
  if (!Array.isArray(released)) return undefined;
  const numbers = released
    .filter((row): row is { drafted: true; invoiceNumber: string } => Boolean(row) && row.drafted === true)
    .map((row) => row.invoiceNumber);
  if (numbers.length === 0) return undefined;
  return `Draft invoice ${numbers.join(", ")} is waiting on the Invoicing page. Nothing was sent.`;
}

export function teamTransport(projectId: string, deliverableId: string): ReviewTransport {
  const base = `/api/production/projects/${projectId}/deliverables/${deliverableId}/review`;
  return {
    load: () => call(base, undefined, (j) => j as ReviewPayload, "The review could not be loaded."),
    contentUrl: (versionId) => `${base}/versions/${versionId}/content`,
    downloadUrl: (versionId) => `${base}/versions/${versionId}/content?download=1`,
    addNote: (versionId, note: NewNote) =>
      call(`${base}/versions/${versionId}/notes`, post(note), (j) => j as ReviewNoteView, "The note was not saved."),
    decide: (versionId, decision) =>
      call(`${base}/versions/${versionId}/decision`, post({ decision }), draftedInvoices, "The decision was not saved."),
    setResolved: (noteId, resolved) =>
      call(`${base}/notes/${noteId}`, post({ resolved }, "PATCH"), nothing, "The note was not updated."),
    deleteNote: (noteId) =>
      call(`${base}/notes/${noteId}`, { method: "DELETE" }, nothing, "The note was not deleted."),
  };
}

export interface PublicReviewMeta {
  label: string | null;
  allowComments: boolean;
  allowDownload: boolean;
  expiresAt: string | null;
}

/**
 * The client link. `authorName` is read at call time, because the reviewer
 * types their name into the room after the transport already exists.
 */
export function publicTransport(
  token: string,
  opts: { allowDownload: boolean; authorName: () => string; onMeta?: (meta: PublicReviewMeta) => void },
): ReviewTransport {
  const base = `/api/review/public/${token}`;
  return {
    load: () =>
      call(
        base,
        undefined,
        (j) => {
          const { review, ...meta } = j as PublicReviewMeta & { review: ReviewPayload };
          opts.onMeta?.(meta);
          return review;
        },
        "The review could not be loaded.",
      ),
    contentUrl: (versionId) => `${base}/versions/${versionId}/content`,
    downloadUrl: (versionId) => (opts.allowDownload ? `${base}/versions/${versionId}/content?download=1` : null),
    addNote: (versionId, note) =>
      call(
        `${base}/versions/${versionId}/notes`,
        post({ ...note, authorName: opts.authorName() }),
        (j) => j as ReviewNoteView,
        "The note was not saved.",
      ),
    decide: (versionId, decision) =>
      call(
        `${base}/versions/${versionId}/decision`,
        post({ decision, authorName: opts.authorName() }),
        nothing,
        "The decision was not saved.",
      ),
  };
}

/**
 * A client signed into the portal. The server stamps their name from the
 * session, so nothing here asks for one, and the portal offers no download:
 * the producer's delivery files live on the portal's Files page.
 */
export function portalTransport(projectId: string, deliverableId: string): ReviewTransport {
  const base = `/api/portal/projects/${projectId}/review/${deliverableId}`;
  return {
    load: () =>
      call(base, undefined, (j) => (j as { review: ReviewPayload }).review, "The review could not be loaded."),
    contentUrl: (versionId) => `${base}/versions/${versionId}/content`,
    downloadUrl: () => null,
    addNote: (versionId, note) =>
      call(`${base}/versions/${versionId}/notes`, post(note), (j) => j as ReviewNoteView, "The note was not saved."),
    decide: (versionId, decision) =>
      call(`${base}/versions/${versionId}/decision`, post({ decision }), nothing, "The decision was not saved."),
  };
}
