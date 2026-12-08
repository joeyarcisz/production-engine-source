import type { AnnotationShape, ReviewExternalCut } from "@/lib/review-space";

/**
 * The contract between the review room and whoever hosts it. The team page and
 * the no-account client page render the same room; they differ only in the
 * ReviewTransport they pass and in what `can` allows.
 */

export type ReviewDecision = "PENDING" | "APPROVED" | "REVISION_REQUESTED";

export interface ReviewVersionView {
  id: string;
  versionNumber: number;
  fileName: string;
  contentType: string;
  sizeBytes: number | null;
  durationMs: number | null;
  frameRate: number;
  width: number | null;
  height: number | null;
  uploadedByName: string;
  decision: ReviewDecision;
  decidedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
  /** Set when the cut is a link (Vimeo, YouTube, a web page) instead of an upload. */
  external: ReviewExternalCut | null;
}

export interface ReviewNoteView {
  id: string;
  deliverableVersionId: string;
  parentId: string | null;
  timeMs: number | null;
  endTimeMs: number | null;
  body: string;
  annotation: AnnotationShape[] | null;
  authorKind: "TEAM" | "CLIENT";
  authorName: string;
  internal: boolean;
  resolvedAt: string | null;
  resolvedByName: string | null;
  carriedFromNoteId: string | null;
  createdAt: string;
  replies: ReviewNoteView[];
}

export interface ReviewPayload {
  deliverable: { id: string; title: string; status: string; projectId: string };
  versions: ReviewVersionView[];
  /** Top-level notes with nested replies, keyed by version id. */
  notes: Record<string, ReviewNoteView[]>;
}

export interface NewNote {
  body: string;
  timeMs: number | null;
  endTimeMs: number | null;
  annotation: AnnotationShape[] | null;
  parentId: string | null;
  internal: boolean;
}

/** Every call resolves to ok or to a sentence a person can read. Nothing throws. */
export type TransportResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

export interface ReviewTransport {
  load(): Promise<TransportResult<ReviewPayload>>;
  contentUrl(versionId: string): string;
  downloadUrl(versionId: string): string | null;
  addNote(versionId: string, note: NewNote): Promise<TransportResult<ReviewNoteView>>;
  /** May resolve to one sentence worth telling the person who decided. The client link never does. */
  decide(versionId: string, decision: "APPROVED" | "REVISION_REQUESTED"): Promise<TransportResult<string | undefined>>;
  /** Team only. Absent on the client link. */
  setResolved?(noteId: string, resolved: boolean): Promise<TransportResult>;
  deleteNote?(noteId: string): Promise<TransportResult>;
}

export interface ReviewAbilities {
  comment: boolean;
  decide: boolean;
  /** Team members can mark a note internal; a client never sees the toggle. */
  internalNotes: boolean;
}

/** What the stage tells the notes column, and what the notes column asks of the stage. */
export interface StageHandle {
  currentTimeMs(): number;
  seek(timeMs: number): void;
  pause(): void;
  /** Shapes drawn since the last clear, or null when the canvas is empty. */
  takeDrawing(): AnnotationShape[] | null;
  clearDrawing(): void;
}
