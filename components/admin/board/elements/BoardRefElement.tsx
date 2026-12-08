"use client";

import { useCallback, useState } from "react";
import type { BoardElementData, BoardData } from "../shared/board-types";
import CardBase from "../shared/CardBase";
import { SELECTION, TEXT, paperAccent } from "../shared/card-styles";

interface BoardRefElementProps {
  element: BoardElementData;
  boardData?: BoardData;
  onNavigateToBoard: (boardId: string) => void;
}

function BoardIcon({ color }: { color: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke={TEXT.muted}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

function buildSubtitle(boardData?: BoardData): string {
  if (!boardData?._count) return "";
  const parts: string[] = [];
  const { children, elements } = boardData._count;
  if (children > 0) {
    parts.push(`${children} board${children !== 1 ? "s" : ""}`);
  }
  if (elements > 0) {
    parts.push(`${elements} card${elements !== 1 ? "s" : ""}`);
  }
  return parts.join(", ");
}

export default function BoardRefElement({
  element,
  boardData,
  onNavigateToBoard,
}: BoardRefElementProps) {
  const [isHovered, setIsHovered] = useState(false);

  const handleDoubleClick = useCallback(() => {
    if (element.linkedBoardId) {
      onNavigateToBoard(element.linkedBoardId);
    }
  }, [element.linkedBoardId, onNavigateToBoard]);

  const color = paperAccent(element.color) ?? SELECTION.color;
  const subtitle = buildSubtitle(boardData);

  return (
    <CardBase
      className="cursor-pointer"
      style={{ cursor: "pointer" }}
    >
      <div
        className="flex items-center gap-3 p-4"
        onDoubleClick={handleDoubleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Icon box */}
        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{
            backgroundColor: `${color}1F`,
          }}
        >
          <BoardIcon color={color} />
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1">
          <h4
            className="text-[13px] font-medium truncate"
            style={{ color: TEXT.primary }}
          >
            {element.title || "Untitled board"}
          </h4>
          {subtitle && (
            <p className="text-[11px] mt-0.5" style={{ color: TEXT.muted }}>
              {subtitle}
            </p>
          )}
        </div>

        {/* Arrow: fades in on hover */}
        <div
          className="flex-shrink-0 transition-opacity duration-150"
          style={{ opacity: isHovered ? 1 : 0 }}
        >
          <ArrowIcon />
        </div>
      </div>
    </CardBase>
  );
}
