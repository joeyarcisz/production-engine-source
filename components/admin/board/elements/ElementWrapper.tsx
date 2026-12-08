"use client";

import { useCallback, useEffect, useRef } from "react";
import type { BoardElementData } from "../shared/board-types";
import { CARD, SELECTION } from "../shared/card-styles";

interface ElementWrapperProps {
  element: BoardElementData;
  isSelected: boolean;
  isEditing: boolean;
  zoom: number;
  onSelect: (id: string, addToSelection: boolean) => void;
  onStartDrag: (id: string, startX: number, startY: number) => void;
  onResize: (id: string, width: number, height: number) => void;
  onDoubleClick: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

const HANDLE_SIZE = 10;

const handleCursors = {
  nw: "nw-resize",
  ne: "ne-resize",
  sw: "sw-resize",
  se: "se-resize",
} as const;

const handlePositions = {
  nw: { top: -HANDLE_SIZE / 2, left: -HANDLE_SIZE / 2 },
  ne: { top: -HANDLE_SIZE / 2, right: -HANDLE_SIZE / 2 },
  sw: { bottom: -HANDLE_SIZE / 2, left: -HANDLE_SIZE / 2 },
  se: { bottom: -HANDLE_SIZE / 2, right: -HANDLE_SIZE / 2 },
} as const;

type Corner = keyof typeof handlePositions;

export default function ElementWrapper({
  element,
  isSelected,
  isEditing,
  zoom,
  onSelect,
  onStartDrag,
  onResize,
  onDoubleClick,
  onContextMenu,
  children,
  style,
}: ElementWrapperProps) {
  const resizingRef = useRef<{
    corner: Corner;
    startMouseX: number;
    startMouseY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // Don't initiate drag from resize handles
      if ((e.target as HTMLElement).dataset.resizeHandle) return;
      e.stopPropagation();
      onSelect(element.id, e.shiftKey);
      onStartDrag(element.id, e.clientX, e.clientY);
    },
    [element.id, onSelect, onStartDrag]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onDoubleClick(element.id);
    },
    [element.id, onDoubleClick]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, element.id);
    },
    [element.id, onContextMenu]
  );

  const handleResizeMouseDown = useCallback(
    (e: React.MouseEvent, corner: Corner) => {
      e.stopPropagation();
      e.preventDefault();
      resizingRef.current = {
        corner,
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        startWidth: element.width ?? 200,
        startHeight: element.height ?? 100,
      };

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!resizingRef.current) return;
        const { startMouseX, startMouseY, startWidth, startHeight, corner: c } =
          resizingRef.current;

        const dx = (moveEvent.clientX - startMouseX) / zoom;
        const dy = (moveEvent.clientY - startMouseY) / zoom;

        let newWidth = startWidth;
        let newHeight = startHeight;

        if (c === "se" || c === "ne") {
          newWidth = Math.max(80, startWidth + dx);
        }
        if (c === "sw" || c === "nw") {
          newWidth = Math.max(80, startWidth - dx);
        }
        if (c === "se" || c === "sw") {
          newHeight = Math.max(40, startHeight + dy);
        }
        if (c === "ne" || c === "nw") {
          newHeight = Math.max(40, startHeight - dy);
        }

        onResize(element.id, Math.round(newWidth), Math.round(newHeight));
      };

      const handleMouseUp = () => {
        resizingRef.current = null;
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    },
    [element.id, element.width, element.height, zoom, onResize]
  );

  // Clean up resize listeners on unmount
  useEffect(() => {
    return () => {
      resizingRef.current = null;
    };
  }, []);

  // Skip unsorted elements (both x and y are null): after all hooks
  if (element.x === null && element.y === null) return null;

  const wrapperStyle: React.CSSProperties = {
    position: "absolute",
    left: element.x ?? 0,
    top: element.y ?? 0,
    zIndex: element.zIndex,
    cursor: isEditing ? "default" : "move",
    pointerEvents: "auto",
    ...(element.width != null ? { width: element.width } : {}),
    ...(isSelected
      ? {
          outline: SELECTION.outline,
          outlineOffset: SELECTION.outlineOffset,
          boxShadow: SELECTION.halo,
        }
      : {}),
    ...style,
  };

  return (
    <div
      data-board-element="true"
      style={wrapperStyle}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
    >
      {children}

      {isSelected && !isEditing && (
        <>
          {(Object.keys(handlePositions) as Corner[]).map((corner) => (
            <div
              key={corner}
              data-resize-handle="true"
              onMouseDown={(e) => handleResizeMouseDown(e, corner)}
              style={{
                position: "absolute",
                width: HANDLE_SIZE,
                height: HANDLE_SIZE,
                backgroundColor: SELECTION.color,
                borderRadius: "3px",
                border: `2px solid ${CARD.bg}`,
                cursor: handleCursors[corner],
                ...handlePositions[corner],
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
