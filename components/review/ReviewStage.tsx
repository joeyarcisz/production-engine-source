"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  ANNOTATION_COLORS,
  ANNOTATION_TOOLS,
  formatTimecode,
  type AnnotationShape,
} from "@/lib/review-space";
import type { ReviewNoteView, ReviewVersionView, StageHandle } from "./types";
import styles from "./review-stage.module.css";

const RATES = [0.5, 1, 1.5, 2] as const;
const MAX_SHAPES = 40;
const MAX_POINTS = 600;

type Tool = (typeof ANNOTATION_TOOLS)[number];

interface Props {
  version: ReviewVersionView;
  src: string;
  notes: ReviewNoteView[];
  activeNoteId: string | null;
  onSelectNote(id: string): void;
  onTimeChange?(timeMs: number): void;
  canDraw: boolean;
  downloadUrl: string | null;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const ReviewStage = forwardRef<StageHandle, Props>(function ReviewStage(
  { version, src, notes, activeNoteId, onSelectNote, onTimeChange, canDraw, downloadUrl },
  ref,
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef(0);
  const lastReportedRef = useRef(-1);
  const rafRef = useRef<number | null>(null);
  const vfcRef = useRef<number | null>(null);

  const [timeMs, setTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(version.durationMs ?? 0);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rateIndex, setRateIndex] = useState(1);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [buffered, setBuffered] = useState(0);

  const [tool, setTool] = useState<Tool | null>(null);
  const [colorIndex, setColorIndex] = useState(0);
  const [shapes, setShapes] = useState<AnnotationShape[]>([]);
  const [draft, setDraft] = useState<AnnotationShape | null>(null);
  const draggingRef = useRef(false);
  const scrubbingRef = useRef(false);

  const frameStepMs = 1000 / version.frameRate;

  // A cut hosted elsewhere: no local video element, so no scrubbing, frame
  // stepping or drawing applies to it.
  const external = version.external;
  const isLinkOnly = external?.kind === "link";

  const reportTime = useCallback(
    (ms: number) => {
      timeRef.current = ms;
      const rounded = Math.round(ms);
      if (rounded !== lastReportedRef.current) {
        lastReportedRef.current = rounded;
        setTimeMs(rounded);
        onTimeChange?.(rounded);
      }
    },
    [onTimeChange],
  );

  // Reset per-version state.
  useEffect(() => {
    timeRef.current = 0;
    lastReportedRef.current = -1;
    setTimeMs(0);
    setDurationMs(version.durationMs ?? 0);
    setPlaying(false);
    setLoaded(false);
    setError(null);
    setShapes([]);
    setDraft(null);
    setTool(null);
  }, [version.id, version.durationMs]);

  // Time source: requestVideoFrameCallback when available, else rAF + timeupdate while playing.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const withVfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };

    const tick = () => {
      if (!video.paused && !video.ended) {
        reportTime(video.currentTime * 1000);
      }
      if (typeof withVfc.requestVideoFrameCallback === "function") {
        vfcRef.current = withVfc.requestVideoFrameCallback(tick);
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    if (playing) {
      if (typeof withVfc.requestVideoFrameCallback === "function") {
        vfcRef.current = withVfc.requestVideoFrameCallback(tick);
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    }

    return () => {
      if (vfcRef.current !== null && typeof withVfc.cancelVideoFrameCallback === "function") {
        withVfc.cancelVideoFrameCallback(vfcRef.current);
        vfcRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [playing, reportTime]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    reportTime(video.currentTime * 1000);
    if (video.buffered.length > 0) {
      setBuffered(video.buffered.end(video.buffered.length - 1) * 1000);
    }
  }, [reportTime]);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setLoaded(true);
    if (!version.durationMs && Number.isFinite(video.duration)) {
      setDurationMs(video.duration * 1000);
    }
  }, [version.durationMs]);

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      video.pause();
      setPlaying(false);
    }
  }, []);

  const seekTo = useCallback(
    (ms: number) => {
      const video = videoRef.current;
      const clamped = clamp(ms, 0, durationMs || Number.MAX_SAFE_INTEGER);
      if (video) {
        video.currentTime = clamped / 1000;
      }
      reportTime(clamped);
    },
    [durationMs, reportTime],
  );

  const stepFrames = useCallback(
    (frames: number) => {
      const video = videoRef.current;
      if (video) video.pause();
      setPlaying(false);
      seekTo(timeRef.current + frames * frameStepMs);
    },
    [frameStepMs, seekTo],
  );

  const cyclePlaybackRate = useCallback(() => {
    setRateIndex((i) => {
      const next = (i + 1) % RATES.length;
      if (videoRef.current) videoRef.current.playbackRate = RATES[next];
      return next;
    });
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const toggleLoop = useCallback(() => {
    setLoop((l) => {
      if (videoRef.current) videoRef.current.loop = !l;
      return !l;
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    if (document.fullscreenElement === wrapper) {
      void document.exitFullscreen();
    } else {
      void wrapper.requestFullscreen();
    }
  }, []);

  // Keyboard shortcuts on the stage wrapper.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (external) return;
      const key = event.key;
      if (key === " " || key === "k" || key === "K") {
        event.preventDefault();
        togglePlay();
      } else if (key === "j" || key === "J") {
        seekTo(timeRef.current - 5000);
      } else if (key === "l" || key === "L") {
        seekTo(timeRef.current + 5000);
      } else if (key === "ArrowLeft") {
        event.preventDefault();
        if (event.shiftKey) seekTo(timeRef.current - 1000);
        else stepFrames(-1);
      } else if (key === "ArrowRight") {
        event.preventDefault();
        if (event.shiftKey) seekTo(timeRef.current + 1000);
        else stepFrames(1);
      } else if (key === "m" || key === "M") {
        toggleMute();
      } else if (key === "f" || key === "F") {
        toggleFullscreen();
      } else if (key === "Home") {
        seekTo(0);
      } else if (key === "End") {
        seekTo(durationMs);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, seekTo, stepFrames, toggleMute, toggleFullscreen, durationMs, external]);

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || !durationMs) return;
      const rect = track.getBoundingClientRect();
      const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
      seekTo(fraction * durationMs);
    },
    [durationMs, seekTo],
  );

  const onTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubFromClientX(event.clientX);
  };
  const onTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubbingRef.current) scrubFromClientX(event.clientX);
  };
  const onTrackPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onTrackKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (event.shiftKey) seekTo(timeRef.current - 1000);
      else stepFrames(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (event.shiftKey) seekTo(timeRef.current + 1000);
      else stepFrames(1);
    }
  };

  // Annotation drawing.
  const normalizedPoint = (clientX: number, clientY: number): [number, number] => {
    const overlay = overlayRef.current;
    if (!overlay) return [0, 0];
    const rect = overlay.getBoundingClientRect();
    const x = clamp((clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((clientY - rect.top) / rect.height, 0, 1);
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
  };

  const selectTool = (nextTool: Tool) => {
    const video = videoRef.current;
    if (video) video.pause();
    setPlaying(false);
    setTool((current) => (current === nextTool ? null : nextTool));
  };

  const onOverlayPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!tool || !canDrawStage || shapes.length >= MAX_SHAPES) return;
    event.preventDefault();
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = normalizedPoint(event.clientX, event.clientY);
    setDraft({ tool, color: ANNOTATION_COLORS[colorIndex], points: [point, point] });
  };

  const onOverlayPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current || !draft) return;
    const point = normalizedPoint(event.clientX, event.clientY);
    setDraft((current) => {
      if (!current) return current;
      if (current.tool === "pen") {
        if (current.points.length >= MAX_POINTS) return current;
        return { ...current, points: [...current.points, point] };
      }
      return { ...current, points: [current.points[0], point] };
    });
  };

  const onOverlayPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setDraft((current) => {
      if (current) {
        setShapes((prev) => (prev.length >= MAX_SHAPES ? prev : [...prev, current]));
      }
      return null;
    });
  };

  const undoShape = () => setShapes((prev) => prev.slice(0, -1));
  const clearShapes = () => {
    setShapes([]);
    setDraft(null);
  };

  useImperativeHandle(
    ref,
    () => {
      // A cut hosted elsewhere has no player this room can read or seek, and
      // no canvas to draw on.
      if (external) {
        return {
          currentTimeMs: () => 0,
          seek: () => {},
          pause: () => {},
          takeDrawing: () => null,
          clearDrawing: () => {},
        };
      }
      return {
        currentTimeMs: () => timeRef.current,
        seek: (ms: number) => seekTo(ms),
        pause: () => {
          videoRef.current?.pause();
          setPlaying(false);
        },
        takeDrawing: () => (shapes.length > 0 ? shapes : null),
        clearDrawing: clearShapes,
      };
    },
    [seekTo, shapes, external],
  );

  // No drawing tools on a version hosted elsewhere, whichever kind it is.
  const canDrawStage = canDraw && !external;

  const activeNote = notes.find((n) => n.id === activeNoteId) ?? null;
  const showActiveNoteShapes =
    !!activeNote?.annotation &&
    activeNote.timeMs !== null &&
    (!playing || Math.abs(timeRef.current - activeNote.timeMs) <= frameStepMs);

  const progressFraction = durationMs > 0 ? clamp(timeMs / durationMs, 0, 1) : 0;
  const bufferedFraction = durationMs > 0 ? clamp(buffered / durationMs, 0, 1) : 0;

  const renderShape = (shape: AnnotationShape, key: string, dim: boolean, active: boolean) => {
    const cls = active ? styles.shapeActive : dim ? styles.shapeDim : styles.shape;
    if (shape.tool === "pen") {
      return (
        <polyline
          key={key}
          className={cls}
          points={shape.points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={shape.color}
          vectorEffect="non-scaling-stroke"
        />
      );
    }
    const [[x1, y1], [x2, y2]] = shape.points;
    if (shape.tool === "rect") {
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      return (
        <rect
          key={key}
          className={cls}
          x={x}
          y={y}
          width={Math.abs(x2 - x1)}
          height={Math.abs(y2 - y1)}
          fill="none"
          stroke={shape.color}
          vectorEffect="non-scaling-stroke"
        />
      );
    }
    const colorSlot = ANNOTATION_COLORS.indexOf(shape.color);
    return (
      <line
        key={key}
        className={cls}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={shape.color}
        vectorEffect="non-scaling-stroke"
        markerEnd={shape.tool === "arrow" ? `url(#review-arrowhead-${colorSlot})` : undefined}
      />
    );
  };

  return (
    <div ref={wrapperRef} className={styles.stage}>
      <div className={styles.picture}>
        {!external && !loaded && !error ? <div className={styles.loading}>Loading version.</div> : null}
        {error ? (
          <div className={styles.errorState}>
            <p>{error}</p>
            {downloadUrl ? (
              <a className={styles.downloadLink} href={downloadUrl}>
                Download the file instead
              </a>
            ) : null}
          </div>
        ) : external ? (
          isLinkOnly ? (
            <div className={styles.linkCard}>
              <span className={styles.linkHost}>{new URL(external.url).hostname}</span>
              <a
                className={styles.linkOpen}
                href={external.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open the cut
              </a>
            </div>
          ) : (
            <iframe
              className={styles.video}
              style={{ border: 0 }}
              src={external.embedUrl}
              title={`Cut v${version.versionNumber}`}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )
        ) : (
          <>
            <video
              ref={videoRef}
              className={styles.video}
              src={src}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onVolumeChange={() => setMuted(videoRef.current?.muted ?? false)}
              onError={() =>
                setError(
                  downloadUrl
                    ? "This version could not be played. Try downloading it instead."
                    : "This version could not be played. Reload the page, and if it still fails tell whoever sent it.",
                )
              }
            />
            <svg
              ref={overlayRef}
              className={canDrawStage && tool ? styles.overlayDrawing : styles.overlay}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              onPointerDown={onOverlayPointerDown}
              onPointerMove={onOverlayPointerMove}
              onPointerUp={onOverlayPointerUp}
            >
              <defs>
                {ANNOTATION_COLORS.map((color, i) => (
                  <marker
                    key={color}
                    id={`review-arrowhead-${i}`}
                    markerWidth="8"
                    markerHeight="8"
                    refX="6"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill={color} />
                  </marker>
                ))}
              </defs>
              {showActiveNoteShapes && activeNote?.annotation
                ? activeNote.annotation.map((shape, i) =>
                    renderShape(shape, `active-${i}`, false, true),
                  )
                : null}
              {canDrawStage ? shapes.map((shape, i) => renderShape(shape, `draft-${i}`, false, false)) : null}
              {canDrawStage && draft ? renderShape(draft, "in-progress", false, false) : null}
            </svg>
          </>
        )}
      </div>

      {external ? null : (
      <>
      <div className={styles.timelineWrap}>
        <div
          ref={trackRef}
          className={styles.timelineTrack}
          role="slider"
          tabIndex={0}
          aria-label="Playback position"
          aria-valuemin={0}
          aria-valuemax={durationMs}
          aria-valuenow={timeMs}
          aria-valuetext={formatTimecode(timeMs, version.frameRate)}
          onPointerDown={onTrackPointerDown}
          onPointerMove={onTrackPointerMove}
          onPointerUp={onTrackPointerUp}
          onKeyDown={onTrackKeyDown}
        >
          <svg className={styles.timelineSvg} viewBox="0 0 1000 24" preserveAspectRatio="none">
            <rect className={styles.timelineBase} x={0} y={9} width={1000} height={6} />
            <rect className={styles.timelineBuffered} x={0} y={9} width={bufferedFraction * 1000} height={6} />
            <rect className={styles.timelineProgress} x={0} y={9} width={progressFraction * 1000} height={6} />
            {notes
              .filter((n) => n.timeMs !== null)
              .map((n) => {
                const x = durationMs > 0 ? ((n.timeMs as number) / durationMs) * 1000 : 0;
                const width =
                  n.endTimeMs && durationMs > 0
                    ? Math.max(2, ((n.endTimeMs - (n.timeMs as number)) / durationMs) * 1000)
                    : 4;
                const isActive = n.id === activeNoteId;
                const cls = n.resolvedAt
                  ? styles.markerResolved
                  : isActive
                    ? styles.markerActive
                    : styles.marker;
                return (
                  <rect
                    key={n.id}
                    className={cls}
                    x={x}
                    y={0}
                    width={width}
                    height={24}
                    role="button"
                    tabIndex={0}
                    aria-label={`Note at ${formatTimecode(n.timeMs as number, version.frameRate)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectNote(n.id);
                      seekTo(n.timeMs as number);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectNote(n.id);
                        seekTo(n.timeMs as number);
                      }
                    }}
                  />
                );
              })}
          </svg>
        </div>
      </div>

      <div className={styles.transportStrip}>
        <div className={styles.transportRow}>
          <button
            type="button"
            className={styles.button}
            aria-label={playing ? "Pause" : "Play"}
            onClick={togglePlay}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-label="Step back one frame"
            onClick={() => stepFrames(-1)}
          >
            Frame back
          </button>
          <button
            type="button"
            className={styles.button}
            aria-label="Step forward one frame"
            onClick={() => stepFrames(1)}
          >
            Frame forward
          </button>
          <span className={styles.timecode}>
            {formatTimecode(timeMs, version.frameRate)} / {formatTimecode(durationMs, version.frameRate)}
          </span>
        </div>
        <div className={styles.transportRow}>
          <button
            type="button"
            className={styles.button}
            aria-label={`Playback speed ${RATES[rateIndex]}x`}
            onClick={cyclePlaybackRate}
          >
            {RATES[rateIndex]}x
          </button>
          <button
            type="button"
            className={styles.button}
            aria-label={muted ? "Unmute" : "Mute"}
            onClick={toggleMute}
          >
            {muted ? "Unmute" : "Mute"}
          </button>
          <button
            type="button"
            className={loop ? styles.buttonActive : styles.button}
            aria-label={loop ? "Turn off loop" : "Turn on loop"}
            aria-pressed={loop}
            onClick={toggleLoop}
          >
            Loop
          </button>
          <button
            type="button"
            className={styles.button}
            aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={toggleFullscreen}
          >
            {fullscreen ? "Exit full" : "Full"}
          </button>
          {downloadUrl ? (
            <a className={styles.downloadLink} href={downloadUrl} aria-label="Download this version">
              Download
            </a>
          ) : null}
        </div>
        {canDrawStage ? (
          <div className={styles.transportRow}>
            {ANNOTATION_TOOLS.map((t) => (
              <button
                key={t}
                type="button"
                className={tool === t ? styles.buttonActive : styles.button}
                aria-label={`${t} tool`}
                aria-pressed={tool === t}
                onClick={() => selectTool(t)}
              >
                {t}
              </button>
            ))}
            {ANNOTATION_COLORS.map((color, i) => (
              <button
                key={color}
                type="button"
                className={i === colorIndex ? styles.swatchActive : styles.swatch}
                aria-label={`Color ${color}`}
                aria-pressed={i === colorIndex}
                onClick={() => setColorIndex(i)}
              >
                <svg viewBox="0 0 16 16" width="16" height="16">
                  <circle cx={8} cy={8} r={6} fill={color} />
                </svg>
              </button>
            ))}
            <button
              type="button"
              className={styles.button}
              aria-label="Undo last shape"
              onClick={undoShape}
              disabled={shapes.length === 0}
            >
              Undo
            </button>
            <button
              type="button"
              className={styles.button}
              aria-label="Clear all shapes"
              onClick={clearShapes}
              disabled={shapes.length === 0}
            >
              Clear
            </button>
          </div>
        ) : null}
      </div>
      </>
      )}
    </div>
  );
});
