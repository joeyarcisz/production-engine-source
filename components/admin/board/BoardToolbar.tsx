"use client";

import { useCallback } from "react";
import type { ToolType } from "./shared/board-types";
import { DANGER, PANEL, SELECTION, TEXT } from "./shared/card-styles";

interface BoardToolbarProps {
  activeTool: ToolType | null;
  onToolSelect: (tool: ToolType | null) => void;
  onTrashHover: (hovering: boolean) => void;
  isTrashHighlighted: boolean;
}

interface ToolDef {
  type: ToolType;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

function ToolIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

const tools: (ToolDef | "separator")[] = [
  {
    type: "note",
    label: "Note",
    shortcut: "N",
    icon: (
      <ToolIcon>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <line x1="8" y1="8" x2="16" y2="8" />
        <line x1="8" y1="12" x2="16" y2="12" />
      </ToolIcon>
    ),
  },
  {
    type: "link",
    label: "Link",
    shortcut: "L",
    icon: (
      <ToolIcon>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </ToolIcon>
    ),
  },
  {
    type: "board",
    label: "Board",
    shortcut: "B",
    icon: (
      <ToolIcon>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <rect x="7" y="7" width="10" height="10" rx="1" />
      </ToolIcon>
    ),
  },
  {
    type: "comment",
    label: "Comment",
    shortcut: "M",
    icon: (
      <ToolIcon>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </ToolIcon>
    ),
  },
  "separator",
  {
    type: "line",
    label: "Line",
    shortcut: "W",
    icon: (
      <ToolIcon>
        <line x1="5" y1="12" x2="19" y2="12" />
        <polyline points="12,5 19,12 12,19" />
      </ToolIcon>
    ),
  },
];

function TrashIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3,6 5,6 21,6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

export default function BoardToolbar({
  activeTool,
  onToolSelect,
  onTrashHover,
  isTrashHighlighted,
}: BoardToolbarProps) {
  const handleToolClick = useCallback(
    (type: ToolType) => {
      onToolSelect(activeTool === type ? null : type);
    },
    [activeTool, onToolSelect]
  );

  const handleDragStart = useCallback(
    (e: React.DragEvent, type: ToolType) => {
      e.dataTransfer.setData("tool-type", type);
      e.dataTransfer.effectAllowed = "copy";
    },
    []
  );

  return (
    <div
      className="w-14 flex flex-col items-center py-3 gap-1 flex-shrink-0"
      style={{
        background: PANEL.bg,
        borderRight: `1px solid ${PANEL.border}`,
      }}
    >
      {tools.map((item, i) => {
        if (item === "separator") {
          return (
            <div
              key={`sep-${i}`}
              className="w-6 h-px my-1"
              style={{ background: PANEL.border }}
            />
          );
        }

        const isActive = activeTool === item.type;

        return (
          <button
            key={item.type}
            type="button"
            draggable="true"
            onDragStart={(e) => handleDragStart(e, item.type)}
            onClick={() => handleToolClick(item.type)}
            title={item.shortcut}
            className="flex flex-col items-center justify-center cursor-pointer gap-[3px] transition-all duration-150"
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              fontSize: 9,
              letterSpacing: "0.06em",
              textTransform: "uppercase" as const,
              ...(isActive
                ? {
                    background: SELECTION.tint,
                    border: `1px solid ${SELECTION.tintBorder}`,
                    color: SELECTION.color,
                  }
                : {
                    background: "transparent",
                    color: TEXT.muted,
                    border: "1px solid transparent",
                  }),
            }}
            onMouseEnter={(e) => {
              if (!isActive) {
                e.currentTarget.style.color = TEXT.primary;
                e.currentTarget.style.background = PANEL.hover;
              }
            }}
            onMouseLeave={(e) => {
              if (!isActive) {
                e.currentTarget.style.color = TEXT.muted;
                e.currentTarget.style.background = "transparent";
              }
            }}
          >
            {item.icon}
            {item.label}
          </button>
        );
      })}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Separator before trash */}
      <div
        className="w-6 h-px mb-2"
        style={{ background: PANEL.border }}
      />

      {/* Trash */}
      <button
        type="button"
        title="Delete"
        onMouseEnter={() => onTrashHover(true)}
        onMouseLeave={() => onTrashHover(false)}
        className="flex flex-col items-center justify-center cursor-pointer gap-[3px] transition-all duration-150"
        style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          fontSize: 9,
          letterSpacing: "0.06em",
          textTransform: "uppercase" as const,
          ...(isTrashHighlighted
            ? {
                background: DANGER.tint,
                border: `1px solid ${DANGER.tintBorder}`,
                color: DANGER.ink,
              }
            : {
                background: "transparent",
                color: TEXT.muted,
                border: "1px solid transparent",
              }),
        }}
      >
        <TrashIcon />
        Trash
      </button>
    </div>
  );
}
