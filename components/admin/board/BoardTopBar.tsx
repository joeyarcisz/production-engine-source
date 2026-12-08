"use client";

import { useCallback } from "react";
import type { BoardPath } from "./shared/board-types";
import { CARD, PANEL, TEXT } from "./shared/card-styles";

interface BoardTopBarProps {
  boardPath: BoardPath[];
  zoom: number;
  onNavigateUp: (boardId: string) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitToContent: () => void;
}

export default function BoardTopBar({
  boardPath,
  zoom,
  onNavigateUp,
  onZoomIn,
  onZoomOut,
  onFitToContent,
}: BoardTopBarProps) {
  const handleZoomTextDoubleClick = useCallback(() => {
    onFitToContent();
  }, [onFitToContent]);

  return (
    <>
    {/* pr-36 keeps the breadcrumbs clear of the Unsorted toggle (BoardUnsortedTray,
        top-right). Without it a long title on a phone wrapped and ran under the
        toggle; the title now truncates short of it instead. */}
    <div
      className="absolute top-0 left-0 right-0 h-12 flex items-center pl-4 pr-36 z-[100] pointer-events-none"
      style={{
        background:
          "linear-gradient(to bottom, rgba(233,228,217,0.98) 0%, rgba(233,228,217,0.8) 60%, rgba(233,228,217,0) 100%)",
      }}
    >
      {/* Breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2 pointer-events-auto">
        {boardPath.map((segment, i) => {
          const isLast = i === boardPath.length - 1;

          return (
            <span key={`${segment.id}-${i}`} className="flex min-w-0 items-center gap-2">
              {i > 0 && (
                <span className="text-[12px]" style={{ color: TEXT.muted }}>/</span>
              )}
              {isLast ? (
                <span className="truncate font-[family-name:var(--font-heading)] font-bold text-[15px]" style={{ color: TEXT.primary }}>
                  {segment.title}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateUp(segment.id)}
                  className="cursor-pointer text-[12px] underline-offset-4 hover:underline"
                  style={{ background: "transparent", color: TEXT.muted }}
                >
                  {segment.title}
                </button>
              )}
            </span>
          );
        })}
      </div>

    </div>

      {/* Zoom controls: bottom-right so they don't overlap unsorted button */}
      <div
        className="absolute bottom-4 right-4 z-[100] pointer-events-auto rounded-lg px-2 py-1 flex items-center gap-2"
        style={{
          background: PANEL.bg,
          border: `1px solid ${PANEL.border}`,
          boxShadow: CARD.shadow,
        }}
      >
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Zoom out"
          className="w-7 h-7 flex items-center justify-center rounded-md cursor-pointer text-sm transition-colors"
          style={{ background: "transparent", color: TEXT.secondary }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = PANEL.hover;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
          }}
        >
          &minus;
        </button>
        <span
          onDoubleClick={handleZoomTextDoubleClick}
          className="cursor-pointer select-none min-w-[3ch] text-center text-[12px]"
          style={{ color: TEXT.secondary }}
        >
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoom in"
          className="w-7 h-7 flex items-center justify-center rounded-md cursor-pointer text-sm transition-colors"
          style={{ background: "transparent", color: TEXT.secondary }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = PANEL.hover;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
          }}
        >
          +
        </button>
      </div>
    </>
  );
}
