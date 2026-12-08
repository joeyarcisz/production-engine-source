"use client";

/**
 * LivePreviewWindow: the small fixed card that shows AI work taking shape.
 *
 * Shared by the estimator (three paths landing one by one) and the intake
 * read (detect, extract, parse, price). It owns only the frame: position,
 * the stage rail and the close control. Callers pass the rows.
 *
 * Deliberately small. It sits bottom-right, never covers the composer, and
 * goes away on its own a moment after `done` unless the pointer is over it.
 * Colors come from the same tokens as the surrounding page (card, card
 * border, steel, muted), so it reads as part of the paper it sits on rather
 * than as a modal.
 */

import { useEffect, useState, type ReactNode } from "react";

export interface LivePreviewStage {
  key: string;
  label: string;
}

interface LivePreviewWindowProps {
  /** Mount while true; the window fades itself out after `done`. */
  active: boolean;
  title: string;
  stages: LivePreviewStage[];
  /** Key of the current stage, or null before the first event. */
  currentStage: string | null;
  /** True once the work finished; starts the auto-dismiss timer. */
  done: boolean;
  /** Milliseconds to linger after done. Default 2600. */
  lingerMs?: number;
  onClose?: () => void;
  children?: ReactNode;
}

export default function LivePreviewWindow({
  active,
  title,
  stages,
  currentStage,
  done,
  lingerMs = 2600,
  onClose,
  children,
}: LivePreviewWindowProps) {
  const [hidden, setHidden] = useState(false);
  const [hovered, setHovered] = useState(false);

  // A new run un-hides the window. Adjusted during render (the React
  // "storing information from previous renders" pattern) rather than in an
  // effect, so the un-hide never costs an extra committed frame.
  const running = active && !done;
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (running) setHidden(false);
  }

  useEffect(() => {
    if (!done || hovered || hidden) return;
    const timer = setTimeout(() => setHidden(true), lingerMs);
    return () => clearTimeout(timer);
  }, [done, hovered, hidden, lingerMs]);

  if (!active || hidden) return null;

  const currentIndex = stages.findIndex((s) => s.key === currentStage);

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label={title}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="fixed bottom-4 right-4 z-40 w-[300px] max-w-[calc(100vw-2rem)] bg-card border border-card-border rounded shadow-lg text-white"
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-card-border">
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full ${done ? "bg-emerald-400" : "bg-steel animate-pulse"}`}
        />
        <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {title}
        </span>
        <button
          type="button"
          onClick={() => {
            setHidden(true);
            onClose?.();
          }}
          aria-label="Close preview"
          className="ml-auto text-muted hover:text-white text-xs leading-none px-1"
        >
          ×
        </button>
      </div>

      <ol className="px-3 py-2 space-y-0.5 border-b border-card-border/70">
        {stages.map((stage, index) => {
          const state =
            done || index < currentIndex
              ? "done"
              : index === currentIndex
                ? "current"
                : "pending";
          return (
            <li
              key={stage.key}
              className={`flex items-center gap-2 text-[11px] ${
                state === "pending" ? "text-muted/60" : state === "current" ? "text-white" : "text-muted"
              }`}
            >
              <span aria-hidden className="w-3 text-center">
                {state === "done" ? "✓" : state === "current" ? "›" : "·"}
              </span>
              <span>{stage.label}</span>
            </li>
          );
        })}
      </ol>

      {children ? <div className="px-3 py-2 space-y-2">{children}</div> : null}
    </aside>
  );
}
