"use client";

import { useCallback, useState } from "react";
import type { BoardElementData } from "../shared/board-types";
import { COLUMN, SELECTION, TEXT } from "../shared/card-styles";

interface ColumnElementProps {
  element: BoardElementData;
  isEditing: boolean;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
  onDropIntoColumn: (elementId: string, columnId: string) => void;
  onFileDropInColumn?: (files: FileList, columnId: string) => void;
  renderElement: (el: BoardElementData) => React.ReactNode;
}

export default function ColumnElement({
  element,
  isEditing,
  onUpdateElement,
  onDropIntoColumn,
  onFileDropInColumn,
  renderElement,
}: ColumnElementProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const columnChildren = element.columnChildren ?? [];

  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onUpdateElement(element.id, { title: e.target.value });
    },
    [element.id, onUpdateElement]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation(); // Prevent canvas from stealing the drop
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation(); // Prevent canvas from also handling this drop
      setIsDragOver(false);

      // Handle file drops from desktop
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        if (onFileDropInColumn) {
          onFileDropInColumn(e.dataTransfer.files, element.id);
        }
        return;
      }

      // Handle dragged elements from within the board
      const draggedId = e.dataTransfer.getData("text/plain");
      if (draggedId) {
        onDropIntoColumn(draggedId, element.id);
      }
    },
    [element.id, onDropIntoColumn, onFileDropInColumn]
  );

  const childCount = columnChildren.length;
  const countLabel = `${childCount} item${childCount !== 1 ? "s" : ""}`;

  return (
    <div
      style={{
        background: COLUMN.bg,
        border: `1px solid ${COLUMN.border}`,
        borderRadius: 12,
        overflow: "hidden",
        minWidth: 220,
        width: element.width ?? undefined,
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: "14px 16px 10px",
          borderBottom: `1px solid ${COLUMN.border}`,
        }}
      >
        <div className="flex items-center gap-2">
          {isEditing ? (
            <input aria-label="Column title"
              type="text"
              value={element.title ?? ""}
              onChange={handleTitleChange}
              className="font-[family-name:var(--font-heading)] font-bold text-sm uppercase tracking-[0.08em] bg-transparent border-none focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 w-full placeholder:text-[#6b6156]"
              style={{ color: TEXT.primary }}
              placeholder="Column title"
            />
          ) : (
            <div
              className="font-[family-name:var(--font-heading)] font-bold text-[14px] uppercase tracking-[0.08em]"
              style={{ color: TEXT.primary }}
            >
              {element.title || "Untitled"}
            </div>
          )}
          <span
            className="text-[10px] normal-case flex-shrink-0"
            style={{ color: TEXT.muted }}
          >
            {countLabel}
          </span>
        </div>
      </div>

      {/* Body / drop zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          padding: 8,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          minHeight: 80,
          transition: "all 150ms ease",
          pointerEvents: "auto",
          ...(isDragOver
            ? {
                border: `2px dashed ${SELECTION.tintBorder}`,
                background: SELECTION.tint,
              }
            : {}),
        }}
      >
        {columnChildren.length > 0 ? (
          columnChildren.map((child) => (
            <div key={child.id}>{renderElement(child)}</div>
          ))
        ) : (
          <p
            className="text-center"
            style={{
              fontSize: 11,
              color: TEXT.muted,
              paddingTop: 24,
              paddingBottom: 24,
            }}
          >
            Drop items here
          </p>
        )}
      </div>
    </div>
  );
}
