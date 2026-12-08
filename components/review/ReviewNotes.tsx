"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { formatTimecode, REVIEW_DECISION_LABELS, REVIEW_NOTE_MAX_LENGTH } from "@/lib/review-space";
import type {
  NewNote,
  ReviewAbilities,
  ReviewNoteView,
  ReviewTransport,
  ReviewVersionView,
  StageHandle,
} from "./types";
import styles from "./review-notes.module.css";

type Filter = "all" | "open" | "resolved";

interface ReviewNotesProps {
  version: ReviewVersionView;
  notes: ReviewNoteView[];
  transport: ReviewTransport;
  can: ReviewAbilities;
  stage: React.RefObject<StageHandle | null>;
  currentTimeMs: number;
  activeNoteId: string | null;
  onSelectNote(id: string | null): void;
  onChanged(): void;
  authorName?: string;
  onAuthorName?(name: string): void;
  isNewest?: boolean;
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function noteChipLabel(note: ReviewNoteView, frameRate: number): string {
  if (note.timeMs === null) return "General";
  const start = formatTimecode(note.timeMs, frameRate);
  if (note.endTimeMs !== null) {
    return `${start} to ${formatTimecode(note.endTimeMs, frameRate)}`;
  }
  return start;
}

function currentTimeLabel(timeMs: number, frameRate: number): string {
  return `At ${formatTimecode(timeMs, frameRate)}`;
}

export function ReviewNotes({
  version,
  notes,
  transport,
  can,
  stage,
  currentTimeMs,
  activeNoteId,
  onSelectNote,
  onChanged,
  authorName,
  onAuthorName,
  isNewest = true,
}: ReviewNotesProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [internalOnly, setInternalOnly] = useState(false);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [deleteArmedId, setDeleteArmedId] = useState<string | null>(null);
  const [decisionArmed, setDecisionArmed] = useState(false);
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [decisionBusy, setDecisionBusy] = useState<"APPROVED" | "REVISION_REQUESTED" | null>(null);

  // A link cut has no player to read a time or a drawing from, so every note
  // on it is a general note.
  // Any cut hosted elsewhere: the room cannot read its player's time.
  const isLinkOnly = version.external !== null;

  const [name, setName] = useState(authorName ?? "");
  const [body, setBody] = useState("");
  const [general, setGeneral] = useState(false);
  const [internalDraft, setInternalDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const threadRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decisionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (deleteTimer.current) clearTimeout(deleteTimer.current);
      if (decisionTimer.current) clearTimeout(decisionTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!activeNoteId) return;
    const el = threadRefs.current[activeNoteId];
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [activeNoteId]);

  const openCount = useMemo(() => notes.filter((n) => !n.resolvedAt).length, [notes]);
  const resolvedCount = notes.length - openCount;

  const visible = useMemo(() => {
    let list = notes;
    if (filter === "open") list = list.filter((n) => !n.resolvedAt);
    if (filter === "resolved") list = list.filter((n) => n.resolvedAt);
    if (internalOnly) list = list.filter((n) => n.internal);
    return [...list].sort((a, b) => {
      if (a.timeMs === null && b.timeMs === null) return 0;
      if (a.timeMs === null) return 1;
      if (b.timeMs === null) return -1;
      return a.timeMs - b.timeMs;
    });
  }, [notes, filter, internalOnly]);

  function armDelete(id: string) {
    setDeleteArmedId(id);
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
    deleteTimer.current = setTimeout(() => setDeleteArmedId(null), 4000);
  }

  async function handleDelete(id: string) {
    if (!transport.deleteNote) return;
    if (deleteArmedId !== id) {
      armDelete(id);
      return;
    }
    if (deleteTimer.current) clearTimeout(deleteTimer.current);
    setDeleteArmedId(null);
    setBusyNoteId(id);
    const result = await transport.deleteNote(id);
    setBusyNoteId(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onChanged();
  }

  async function handleResolve(note: ReviewNoteView) {
    if (!transport.setResolved) return;
    setBusyNoteId(note.id);
    const result = await transport.setResolved(note.id, !note.resolvedAt);
    setBusyNoteId(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onChanged();
  }

  /** On the client link every write carries the reviewer's name. The transport
   *  reads it at call time, so it is handed over before the request. */
  function nameReady(): boolean {
    if (!onAuthorName) return true;
    if (!name.trim()) {
      toast.error("Enter your name first, so the team knows who this is from.");
      return false;
    }
    onAuthorName(name.trim());
    return true;
  }

  async function handleReply(parentId: string) {
    const text = replyText.trim();
    if (!text) return;
    if (!nameReady()) return;
    setReplyBusy(true);
    const note: NewNote = {
      body: text,
      timeMs: null,
      endTimeMs: null,
      annotation: null,
      parentId,
      internal: false,
    };
    const result = await transport.addNote(version.id, note);
    setReplyBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setReplyText("");
    setReplyOpenId(null);
    onChanged();
  }

  function armDecision() {
    setDecisionArmed(true);
    if (decisionTimer.current) clearTimeout(decisionTimer.current);
    decisionTimer.current = setTimeout(() => setDecisionArmed(false), 4000);
  }

  async function handleDecide(decision: "APPROVED" | "REVISION_REQUESTED") {
    if (decision === "APPROVED" && !decisionArmed) {
      armDecision();
      return;
    }
    if (!nameReady()) return;
    if (decisionTimer.current) clearTimeout(decisionTimer.current);
    setDecisionArmed(false);
    setDecisionBusy(decision);
    const result = await transport.decide(version.id, decision);
    setDecisionBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (result.value) toast.success(result.value);
    onChanged();
  }

  async function handleSubmit() {
    const text = body.trim();
    if (!text) return;
    if (!nameReady()) return;
    setSubmitting(true);
    let annotation = null;
    if (!isLinkOnly) {
      const drawing = stage.current?.takeDrawing() ?? null;
      if (drawing && !general) {
        annotation = drawing;
      }
    }
    const note: NewNote = {
      body: text,
      timeMs: isLinkOnly || general ? null : currentTimeMs,
      endTimeMs: null,
      annotation,
      parentId: null,
      internal: can.internalNotes && internalDraft,
    };
    const result = await transport.addNote(version.id, note);
    setSubmitting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (annotation) stage.current?.clearDrawing();
    setBody("");
    setGeneral(false);
    setInternalDraft(false);
    onChanged();
  }

  function selectNote(note: ReviewNoteView) {
    onSelectNote(note.id === activeNoteId ? null : note.id);
    if (note.timeMs !== null) stage.current?.seek(note.timeMs);
  }

  const remaining = REVIEW_NOTE_MAX_LENGTH - body.length;
  const showCounter = body.length > REVIEW_NOTE_MAX_LENGTH * 0.8;

  return (
    <section className={styles.column} aria-label="Review notes">
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <h2 className={styles.title}>Notes</h2>
          <span className={styles.counts} aria-live="polite">
            {openCount} open, {resolvedCount} resolved
          </span>
        </div>
        <div className={styles.filters}>
          {(["all", "open", "resolved"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={`${styles.filterButton} ${filter === f ? styles.filterButtonActive : ""}`}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
            >
              {f === "all" ? "All" : f === "open" ? "Open" : "Resolved"}
            </button>
          ))}
          {can.internalNotes ? (
            <button
              type="button"
              className={`${styles.filterButton} ${internalOnly ? styles.filterButtonActive : ""}`}
              onClick={() => setInternalOnly((v) => !v)}
              aria-pressed={internalOnly}
            >
              Internal only
            </button>
          ) : null}
        </div>
      </header>

      <div className={styles.list}>
        {visible.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>No notes on this version yet</p>
            <p className={styles.emptyDetail}>
              {can.comment
                ? "Pause on a frame and write the first one."
                : "Notes are turned off for this link."}
            </p>
          </div>
        ) : (
          visible.map((note) => {
            const isActive = activeNoteId === note.id;
            const busy = busyNoteId === note.id;
            return (
              <div
                key={note.id}
                ref={(el) => {
                  threadRefs.current[note.id] = el;
                }}
                className={`${styles.thread} ${isActive ? styles.threadActive : ""}`}
              >
                <div className={styles.threadHead}>
                  <button
                    type="button"
                    className={styles.chip}
                    onClick={() => selectNote(note)}
                  >
                    {noteChipLabel(note, version.frameRate)}
                  </button>
                  <span className={styles.meta}>
                    <span className={styles.author}>{note.authorName}</span>
                    <span>{note.authorKind === "CLIENT" ? "Client" : "Team"}</span>
                    <span>{formatWhen(note.createdAt)}</span>
                    {note.annotation ? <span className={styles.tag}>Drawing</span> : null}
                    {note.carriedFromNoteId ? (
                      <span className={styles.tag}>Carried from the last version</span>
                    ) : null}
                    {note.internal ? <span className={styles.tag}>Internal</span> : null}
                    {note.resolvedAt ? <span className={styles.tag}>Resolved</span> : null}
                  </span>
                </div>
                <p className={styles.body}>{note.body}</p>

                {note.replies.length > 0 ? (
                  <div className={styles.replies}>
                    {note.replies.map((reply) => (
                      <div key={reply.id} className={styles.reply}>
                        <div className={styles.replyMeta}>
                          <span className={styles.author}>{reply.authorName}</span>{" "}
                          {reply.authorKind === "CLIENT" ? "Client" : "Team"} · {formatWhen(reply.createdAt)}
                        </div>
                        <p className={styles.replyBody}>{reply.body}</p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className={styles.threadFooter}>
                  {can.comment ? (
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => setReplyOpenId(replyOpenId === note.id ? null : note.id)}
                    >
                      Reply
                    </button>
                  ) : null}
                  {transport.setResolved ? (
                    <button
                      type="button"
                      className={styles.textButton}
                      disabled={busy}
                      onClick={() => handleResolve(note)}
                    >
                      {note.resolvedAt ? "Reopen" : "Resolve"}
                    </button>
                  ) : null}
                  {transport.deleteNote ? (
                    <button
                      type="button"
                      className={`${styles.textButton} ${styles.textButtonDanger}`}
                      disabled={busy}
                      onClick={() => handleDelete(note.id)}
                    >
                      {deleteArmedId === note.id ? "Delete this note?" : "Delete"}
                    </button>
                  ) : null}
                </div>

                {replyOpenId === note.id ? (
                  <div className={styles.replyBox}>
                    <label className={styles.label} htmlFor={`reply-${note.id}`}>
                      Reply
                    </label>
                    <textarea
                      id={`reply-${note.id}`}
                      className={styles.textarea}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          handleReply(note.id);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={styles.submit}
                      disabled={replyBusy || !replyText.trim()}
                      onClick={() => handleReply(note.id)}
                    >
                      Send reply
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {can.decide ? (
        <div className={styles.decisionBar}>
          {isNewest ? (
            <>
              <p className={styles.decisionCurrent}>
                {REVIEW_DECISION_LABELS[version.decision]}
                {version.decidedByName && version.decidedAt
                  ? ` by ${version.decidedByName} on ${formatWhen(version.decidedAt)}`
                  : ""}
              </p>
              <div className={styles.decisionButtons}>
                <button
                  type="button"
                  className={styles.actionButton}
                  disabled={decisionBusy !== null}
                  onClick={() => handleDecide("APPROVED")}
                >
                  {decisionArmed ? "Confirm approval" : "Approve this version"}
                </button>
                <button
                  type="button"
                  className={`${styles.actionButton} ${styles.actionButtonSecondary}`}
                  disabled={decisionBusy !== null}
                  onClick={() => handleDecide("REVISION_REQUESTED")}
                >
                  Request changes
                </button>
              </div>
            </>
          ) : (
            <p className={styles.quietLine}>Decisions are made on the newest version.</p>
          )}
        </div>
      ) : null}

      {can.comment ? (
        <div className={styles.composer}>
          {onAuthorName ? (
            <div>
              <label className={styles.label} htmlFor="review-note-author">
                Your name
              </label>
              <input
                id="review-note-author"
                className={styles.input}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          ) : null}
          <div>
            <label className={styles.label} htmlFor="review-note-body">
              Note
            </label>
            <textarea
              id="review-note-body"
              className={styles.textarea}
              value={body}
              maxLength={REVIEW_NOTE_MAX_LENGTH}
              onFocus={() => stage.current?.pause()}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
          </div>
          <div className={styles.composerFootRow}>
            <span>
              {isLinkOnly
                ? "General note"
                : general
                  ? "General note, no timecode"
                  : currentTimeLabel(currentTimeMs, version.frameRate)}
            </span>
            {showCounter ? <span className={styles.counter}>{remaining} left</span> : null}
          </div>
          {isLinkOnly ? null : (
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={general}
                onChange={(e) => setGeneral(e.target.checked)}
              />
              General note, no timecode
            </label>
          )}
          {can.internalNotes ? (
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={internalDraft}
                onChange={(e) => setInternalDraft(e.target.checked)}
              />
              Internal, the client never sees this
            </label>
          ) : null}
          <div className={styles.submitRow}>
            <span className={styles.hint}>Cmd/Ctrl + Enter to send</span>
            <button
              type="button"
              className={styles.submit}
              disabled={submitting || !body.trim()}
              onClick={handleSubmit}
            >
              Save note
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default ReviewNotes;
