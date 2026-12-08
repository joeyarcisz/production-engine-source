"use client";

import { EmptyState } from "@/components/app/EmptyState";
import type { BoardElementData, BoardElementType } from "./shared/board-types";
import { CARD, PANEL, SELECTION, TEXT } from "./shared/card-styles";

interface BoardUnsortedTrayProps {
  isOpen: boolean;
  onToggle: () => void;
  elements: BoardElementData[];
  onDragStart: (id: string) => void;
}

const TYPE_ICONS: Record<BoardElementType, React.ReactNode> = {
  note: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <line x1="8" y1="8" x2="16" y2="8" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  ),
  link: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  ),
  board: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <rect x="7" y="7" width="10" height="10" rx="1" />
    </svg>
  ),
  column: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="3" width="12" height="18" rx="2" />
    </svg>
  ),
  comment: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  ),
  image: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21,15 16,10 5,21" />
    </svg>
  ),
  file: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14,2 14,8 20,8" />
    </svg>
  ),
  line: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12,5 19,12 12,19" />
    </svg>
  ),
};

function getElementLabel(element: BoardElementData): string {
  if (element.title) return element.title;
  const typeLabels: Record<BoardElementType, string> = {
    note: "Note",
    link: "Link",
    board: "Board",
    column: "Column",
    comment: "Comment",
    image: "Image",
    file: element.fileName ?? "File",
    line: "Line",
  };
  return typeLabels[element.type];
}

export default function BoardUnsortedTray({
  isOpen,
  onToggle,
  elements,
  onDragStart,
}: BoardUnsortedTrayProps) {
  return (
    <>
      {/* Toggle button. Sits above the top bar's fade (z-100), which
          otherwise washes the label out into the ground. */}
      <button
        onClick={onToggle}
        className="absolute top-3 right-3 z-[101] rounded-lg px-3 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] cursor-pointer flex items-center transition-colors"
        style={{
          background: PANEL.bg,
          border: `1px solid ${isOpen ? CARD.borderHover : PANEL.border}`,
          color: isOpen ? TEXT.primary : TEXT.secondary,
          boxShadow: CARD.shadow,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = TEXT.primary;
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = isOpen ? TEXT.primary : TEXT.secondary;
        }}
      >
        Unsorted
        {elements.length > 0 && (
          <span
            className="rounded-full text-[9px] px-1.5 ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px]"
            style={{ background: SELECTION.color, color: CARD.bg }}
          >
            {elements.length}
          </span>
        )}
      </button>

      {/* Panel */}
      <div
        style={{
          transform: isOpen ? "translateX(0)" : "translateX(100%)",
          background: PANEL.bg,
          borderLeft: `1px solid ${PANEL.border}`,
          boxShadow: isOpen ? "-18px 0 40px -24px rgba(34,29,24,0.4)" : "none",
        }}
        className="absolute top-0 right-0 w-60 h-full z-20 overflow-y-auto p-3 pt-12 transition-transform duration-200"
      >
        {elements.length === 0 ? (
          <div className="py-2">
            <EmptyState
              title="Nothing waiting to be placed."
              detail="This tray holds anything that reaches the board without a spot on the canvas. Notes, links, and files you add on the board land where you drop them and go straight onto the canvas, so in normal use the tray stays empty and there is nothing here to sort."
            />
          </div>
        ) : (
          elements.map((element) => (
            <div
              key={element.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", element.id);
                onDragStart(element.id);
              }}
              className="rounded-lg p-2.5 mb-1.5 cursor-grab text-[11px] flex items-center gap-2 transition-colors"
              style={{
                background: CARD.bg,
                border: `1px solid ${CARD.border}`,
                color: TEXT.primary,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = CARD.borderHover;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = CARD.border;
              }}
            >
              <span className="flex-shrink-0" style={{ color: TEXT.muted }}>
                {TYPE_ICONS[element.type]}
              </span>
              <span className="truncate">{getElementLabel(element)}</span>
            </div>
          ))
        )}
      </div>
    </>
  );
}
