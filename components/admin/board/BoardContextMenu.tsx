"use client";

import { useEffect, useRef } from "react";
import type { BoardElementType } from "./shared/board-types";
import { ELEMENT_COLORS } from "./shared/board-types";
import { CARD, DANGER, PANEL, TEXT, paperAccent } from "./shared/card-styles";

interface BoardContextMenuProps {
  x: number;
  y: number;
  elementId?: string;
  onEdit: () => void;
  onDuplicate: () => void;
  onColorChange: (color: string | null) => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onDelete: () => void;
  onCreateElement: (type: BoardElementType, x: number, y: number) => void;
  onPaste: () => void;
  hasClipboard: boolean;
  currentColor: string | null;
  canvasX: number;
  canvasY: number;
  onClose: () => void;
}

function MenuItem({
  label,
  shortcut,
  danger,
  disabled,
  onClick,
}: {
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`
        flex items-center justify-between w-full text-left cursor-pointer transition-colors
        ${disabled ? "opacity-40 cursor-not-allowed" : ""}
      `}
      style={{
        padding: "8px 12px",
        fontSize: 12,
        background: "transparent",
        color: danger ? DANGER.ink : TEXT.primary,
        borderRadius: 6,
        margin: "0 4px",
        width: "calc(100% - 8px)",
      }}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={(e) => {
        if (!disabled) {
          e.currentTarget.style.background = danger
            ? DANGER.tint
            : PANEL.hover;
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "transparent";
      }}
    >
      <span>{label}</span>
      {shortcut && (
        <span style={{ fontSize: 10, color: TEXT.muted }}>{shortcut}</span>
      )}
    </button>
  );
}

function MenuSeparator() {
  return (
    <div
      style={{
        height: 1,
        background: PANEL.border,
        margin: "4px 8px",
      }}
    />
  );
}

export default function BoardContextMenu({
  x,
  y,
  elementId,
  onEdit,
  onDuplicate,
  onColorChange,
  onBringToFront,
  onSendToBack,
  onDelete,
  onCreateElement,
  onPaste,
  hasClipboard,
  currentColor,
  canvasX,
  canvasY,
  onClose,
}: BoardContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      style={{
        top: y,
        left: x,
        position: "absolute",
        zIndex: 50,
        background: PANEL.bg,
        border: `1px solid ${PANEL.border}`,
        borderRadius: 12,
        boxShadow: PANEL.shadow,
        minWidth: 200,
        padding: 4,
      }}
    >
      {elementId ? (
        <>
          <MenuItem
            label="Edit"
            shortcut="Enter"
            onClick={() => {
              onEdit();
              onClose();
            }}
          />
          <MenuItem
            label="Duplicate"
            shortcut="⌘D"
            onClick={() => {
              onDuplicate();
              onClose();
            }}
          />

          {/* Color swatches */}
          <div style={{ padding: "8px 12px", margin: "0 4px" }}>
            <div
              style={{
                fontSize: 10,
                color: TEXT.muted,
                marginBottom: 6,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
              }}
            >
              Color
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {ELEMENT_COLORS.map((color) => {
                const isSelected = currentColor === color.value;
                return (
                  <button
                    key={color.name}
                    title={color.name}
                    onClick={() => {
                      onColorChange(color.value);
                      onClose();
                    }}
                    className="flex-shrink-0 cursor-pointer transition-transform hover:scale-110 flex items-center justify-center"
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      backgroundColor: paperAccent(color.value) ?? CARD.bg,
                      border: isSelected
                        ? `2px solid ${TEXT.primary}`
                        : `2px solid ${color.value ? "transparent" : CARD.borderHover}`,
                    }}
                  >
                    {isSelected && (
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={color.value ? CARD.bg : TEXT.primary}
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <MenuSeparator />

          <MenuItem
            label="Bring to Front"
            shortcut="⌘]"
            onClick={() => {
              onBringToFront();
              onClose();
            }}
          />
          <MenuItem
            label="Send to Back"
            shortcut="⌘["
            onClick={() => {
              onSendToBack();
              onClose();
            }}
          />

          <MenuSeparator />

          <MenuItem
            label="Delete"
            shortcut="⌫"
            danger
            onClick={() => {
              onDelete();
              onClose();
            }}
          />
        </>
      ) : (
        <>
          <MenuItem
            label="Paste"
            shortcut="⌘V"
            disabled={!hasClipboard}
            onClick={() => {
              if (hasClipboard) {
                onPaste();
                onClose();
              }
            }}
          />

          <MenuSeparator />

          <MenuItem
            label="Add Note"
            shortcut="N"
            onClick={() => {
              onCreateElement("note", canvasX, canvasY);
              onClose();
            }}
          />
          <MenuItem
            label="Add Link"
            shortcut="L"
            onClick={() => {
              onCreateElement("link", canvasX, canvasY);
              onClose();
            }}
          />
          <MenuItem
            label="Add Board"
            shortcut="B"
            onClick={() => {
              onCreateElement("board", canvasX, canvasY);
              onClose();
            }}
          />
          <MenuItem
            label="Add Comment"
            shortcut="M"
            onClick={() => {
              onCreateElement("comment", canvasX, canvasY);
              onClose();
            }}
          />
        </>
      )}
    </div>
  );
}
