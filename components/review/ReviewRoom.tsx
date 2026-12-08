"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ReviewStage } from "./ReviewStage";
import { ReviewNotes } from "./ReviewNotes";
import { REVIEW_DECISION_LABELS } from "@/lib/review-space";
import type { ReviewAbilities, ReviewPayload, ReviewTransport, StageHandle } from "./types";
import styles from "./review-room.module.css";

interface Props {
  transport: ReviewTransport;
  can: ReviewAbilities;
  authorName?: string;
  onAuthorName?: (name: string) => void;
  headerSlot?: ReactNode;
  reloadKey?: number;
  initialVersionId?: string;
  /** Hears every successful load, so a host can act on the versions it shows. */
  onLoaded?: (payload: ReviewPayload) => void;
}

export function ReviewRoom({
  transport,
  can,
  authorName,
  onAuthorName,
  headerSlot,
  reloadKey,
  initialVersionId,
  onLoaded,
}: Props) {
  const stageRef = useRef<StageHandle | null>(null);
  const [payload, setPayload] = useState<ReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(initialVersionId ?? null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    transport.load().then((result) => {
      setLoading(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPayload(result.value);
      onLoaded?.(result.value);
      setSelectedVersionId((current) => {
        if (current && result.value.versions.some((v) => v.id === current)) return current;
        return result.value.versions[0]?.id ?? null;
      });
    });
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- transport.load() is the sync entry point on mount and on reloadKey changes
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  if (loading && !payload) {
    return (
      <div className={styles.room}>
        <div className={styles.status}>
          <div className={styles.statusBody}>
            <span className={styles.statusDetail}>Loading the review</span>
          </div>
        </div>
      </div>
    );
  }

  if (error && !payload) {
    return (
      <div className={styles.room}>
        <div className={styles.status}>
          <div className={styles.statusBody}>
            <span className={styles.statusDetail}>{error}</span>
            <button type="button" className={styles.retryButton} onClick={load}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!payload || payload.versions.length === 0) {
    // The header stays: the team's "Upload version" lives in headerSlot, and
    // without it a deliverable with no cut had no way to get its first one.
    return (
      <div className={styles.room}>
        {payload || headerSlot ? (
          <div className={styles.header}>
            {payload ? <span className={styles.title}>{payload.deliverable.title}</span> : null}
            {headerSlot ? <div className={styles.headerSlot}>{headerSlot}</div> : null}
          </div>
        ) : null}
        <div className={styles.status}>
          <div className={styles.statusBody}>
            <span className={styles.statusTitle}>Nothing to review yet</span>
            <span className={styles.statusDetail}>Upload the first version to start the notes.</span>
          </div>
        </div>
      </div>
    );
  }

  const version =
    payload.versions.find((v) => v.id === selectedVersionId) ?? payload.versions[0];
  const notes = payload.notes[version.id] ?? [];
  const isNewest = version.id === payload.versions[0]?.id;

  const selectVersion = (id: string) => {
    if (id === version.id) return;
    setSelectedVersionId(id);
    setActiveNoteId(null);
  };

  return (
    <div className={styles.room}>
      <div className={styles.header}>
        <span className={styles.title}>{payload.deliverable.title}</span>
        <div className={styles.versions}>
          {payload.versions.map((v) => (
            <button
              key={v.id}
              type="button"
              className={styles.versionButton}
              aria-pressed={v.id === version.id}
              onClick={() => selectVersion(v.id)}
            >
              <span className={styles.versionLabel}>{`V${v.versionNumber}`}</span>
              <span className={styles.versionCaption}>{REVIEW_DECISION_LABELS[v.decision]}</span>
            </button>
          ))}
        </div>
        {headerSlot ? <div className={styles.headerSlot}>{headerSlot}</div> : null}
      </div>
      <div className={styles.body}>
        <div className={styles.stageColumn}>
          <ReviewStage
            ref={stageRef}
            version={version}
            src={transport.contentUrl(version.id)}
            notes={notes}
            activeNoteId={activeNoteId}
            onSelectNote={setActiveNoteId}
            onTimeChange={setCurrentTimeMs}
            canDraw={can.comment}
            downloadUrl={version.external ? null : transport.downloadUrl(version.id)}
          />
        </div>
        <div className={styles.notesColumn}>
          <ReviewNotes
            version={version}
            notes={notes}
            transport={transport}
            can={can}
            stage={stageRef}
            currentTimeMs={currentTimeMs}
            activeNoteId={activeNoteId}
            onSelectNote={setActiveNoteId}
            onChanged={load}
            authorName={authorName}
            onAuthorName={onAuthorName}
            isNewest={isNewest}
          />
        </div>
      </div>
    </div>
  );
}

export default ReviewRoom;
