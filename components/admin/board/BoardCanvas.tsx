"use client";

import { useCallback, useEffect, useRef } from "react";
import type {
  BoardElementData,
  BoardData,
  BoardElementType,
  ToolType,
  ContextMenuState,
} from "./shared/board-types";
import { screenToCanvas, clampZoom } from "./shared/board-utils";
import { CANVAS } from "./shared/card-styles";
import { AlignmentGuides } from "./shared/AlignmentGuides";
import ElementWrapper from "./elements/ElementWrapper";
import NoteElement from "./elements/NoteElement";
import CommentElement from "./elements/CommentElement";
import ImageElement from "./elements/ImageElement";
import FileElement from "./elements/FileElement";
import LinkElement from "./elements/LinkElement";
import BoardRefElement from "./elements/BoardRefElement";
import ColumnElement from "./elements/ColumnElement";
import LineElement from "./elements/LineElement";

interface BoardCanvasProps {
  elements: BoardElementData[];
  boards: BoardData[];
  selectedIds: string[];
  zoom: number;
  panX: number;
  panY: number;
  activeTool: ToolType | null;
  editingElementId: string | null;
  isDragging: boolean;
  isPanning: boolean;
  contextMenu: ContextMenuState | null;
  onSelect: (id: string, addToSelection: boolean) => void;
  onClearSelection: () => void;
  onStartDrag: (id: string, startX: number, startY: number) => void;
  onDrag: (deltaX: number, deltaY: number) => void;
  onEndDrag: () => void;
  onResize: (id: string, width: number, height: number) => void;
  onDoubleClick: (id: string) => void;
  onCreateElement: (type: BoardElementType, x: number, y: number) => void;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
  onNavigateToBoard: (boardId: string) => void;
  onDropIntoColumn: (elementId: string, columnId: string) => void;
  onFileDropInColumn: (files: FileList, columnId: string) => void;
  onFileDrop: (files: FileList, x: number, y: number) => void;
  onPanStart: () => void;
  onPan: (deltaX: number, deltaY: number) => void;
  onPanEnd: () => void;
  onZoom: (newZoom: number, centerX: number, centerY: number) => void;
  onContextMenu: (e: React.MouseEvent, elementId?: string) => void;
  onToolUsed: () => void;
  renderOverlay?: React.ReactNode;
}

export default function BoardCanvas({
  elements,
  boards,
  selectedIds,
  zoom,
  panX,
  panY,
  activeTool,
  editingElementId,
  isDragging,
  isPanning,
  onSelect,
  onClearSelection,
  onStartDrag,
  onDrag,
  onEndDrag,
  onResize,
  onDoubleClick,
  onCreateElement,
  onUpdateElement,
  onNavigateToBoard,
  onDropIntoColumn,
  onFileDropInColumn,
  onFileDrop,
  onPanStart,
  onPan,
  onPanEnd,
  onZoom,
  onContextMenu,
  onToolUsed,
  renderOverlay,
}: BoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isPanningRef = useRef(false);
  const dragStartMouseRef = useRef<{ x: number; y: number } | null>(null);

  // Keep isPanningRef in sync with prop so event handlers always read current value
  useEffect(() => {
    isPanningRef.current = isPanning;
  }, [isPanning]);

  // Wrap onStartDrag to also record the mouse start position for drag tracking
  const wrappedOnStartDrag = useCallback(
    (id: string, startX: number, startY: number) => {
      dragStartMouseRef.current = { x: startX, y: startY };
      onStartDrag(id, startX, startY);
    },
    [onStartDrag]
  );

  // Window-level drag tracking: mousemove for dragging elements, mouseup to end drag
  useEffect(() => {
    if (!isDragging || !dragStartMouseRef.current) return;

    const start = dragStartMouseRef.current;

    const handleDragMove = (e: MouseEvent) => {
      const dx = (e.clientX - start.x) / zoom;
      const dy = (e.clientY - start.y) / zoom;
      onDrag(dx, dy);
    };

    const handleDragUp = () => {
      onEndDrag();
      dragStartMouseRef.current = null;
    };

    window.addEventListener("mousemove", handleDragMove);
    window.addEventListener("mouseup", handleDragUp);
    return () => {
      window.removeEventListener("mousemove", handleDragMove);
      window.removeEventListener("mouseup", handleDragUp);
    };
  }, [isDragging, zoom, onDrag, onEndDrag]);

  // ---------- cursor ----------
  let cursor = "default";
  if (activeTool) {
    cursor = "crosshair";
  } else if (isPanning) {
    cursor = "grabbing";
  } else {
    cursor = "grab";
  }

  // ---------- helpers ----------
  const getCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return screenToCanvas(clientX, clientY, panX, panY, zoom, rect);
    },
    [panX, panY, zoom]
  );

  // ---------- mouse handlers ----------
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // Only handle left button clicks
      if (e.button !== 0) return;
      // Skip if the click originated from an element (ElementWrapper stops propagation,
      // but check for any interactive child like inputs/buttons)
      const target = e.target as HTMLElement;
      if (target.closest("[data-board-element]")) return;

      if (activeTool) {
        // Create element at canvas coordinates
        const { x, y } = getCanvasCoords(e.clientX, e.clientY);
        onCreateElement(activeTool, x, y);
        onToolUsed();
      } else {
        // Start panning
        lastMouseRef.current = { x: e.clientX, y: e.clientY };
        onPanStart();
      }
    },
    [activeTool, getCanvasCoords, onCreateElement, onToolUsed, onPanStart]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (isPanningRef.current) {
        const deltaX = e.clientX - lastMouseRef.current.x;
        const deltaY = e.clientY - lastMouseRef.current.y;
        lastMouseRef.current = { x: e.clientX, y: e.clientY };
        onPan(deltaX, deltaY);
      }
    },
    [onPan]
  );

  const handleMouseUp = useCallback(() => {
    if (isPanningRef.current) {
      onPanEnd();
    }
  }, [onPanEnd]);

  // Also listen for mouseup at window level for panning (in case mouse leaves canvas)
  useEffect(() => {
    if (!isPanning) return;
    const handleWindowMouseUp = () => {
      onPanEnd();
    };
    window.addEventListener("mouseup", handleWindowMouseUp);
    return () => window.removeEventListener("mouseup", handleWindowMouseUp);
  }, [isPanning, onPanEnd]);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      // Only clear selection when clicking on the canvas background (not on elements)
      const target = e.target as HTMLElement;
      if (!target.closest("[data-board-element]")) {
        onClearSelection();
      }
    },
    [onClearSelection]
  );

  // ---------- wheel (zoom) ----------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const newZoom = clampZoom(zoom * (1 - e.deltaY * 0.001));
      const rect = container.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      onZoom(newZoom, cursorX, cursorY);
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", handleWheel);
    };
  }, [zoom, onZoom]);

  // ---------- drag & drop ----------
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();

      const toolType = e.dataTransfer.getData("tool-type");
      if (toolType) {
        const { x, y } = getCanvasCoords(e.clientX, e.clientY);
        onCreateElement(toolType as BoardElementType, x, y);
        return;
      }

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const { x, y } = getCanvasCoords(e.clientX, e.clientY);
        onFileDrop(e.dataTransfer.files, x, y);
      }
    },
    [getCanvasCoords, onCreateElement, onFileDrop]
  );

  const handleContextMenuEvent = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      onContextMenu(e);
    },
    [onContextMenu]
  );

  // ---------- element rendering ----------
  // Not wrapped in useCallback: recursive reference (ColumnElement) prevents memoization
  function renderElementContent(el: BoardElementData): React.ReactNode {
    const isEditing = editingElementId === el.id;

    switch (el.type) {
      case "note":
        return (
          <NoteElement
            element={el}
            isEditing={isEditing}
            onUpdateElement={onUpdateElement}
          />
        );
      case "comment":
        return (
          <CommentElement
            element={el}
            isEditing={isEditing}
            onUpdateElement={onUpdateElement}
          />
        );
      case "image":
        return (
          <ImageElement
            element={el}
            isEditing={isEditing}
            onUpdateElement={onUpdateElement}
          />
        );
      case "file":
        return <FileElement element={el} />;
      case "link":
        return (
          <LinkElement
            element={el}
            isEditing={isEditing}
            onUpdateElement={onUpdateElement}
          />
        );
      case "board": {
        const boardData = boards.find((b) => b.id === el.linkedBoardId);
        return (
          <BoardRefElement
            element={el}
            boardData={boardData}
            onNavigateToBoard={onNavigateToBoard}
          />
        );
      }
      case "column":
        return (
          <ColumnElement
            element={el}
            isEditing={isEditing}
            onUpdateElement={onUpdateElement}
            onDropIntoColumn={onDropIntoColumn}
            onFileDropInColumn={onFileDropInColumn}
            renderElement={renderElementContent}
          />
        );
      default:
        return null;
    }
  }

  // Filter elements for rendering
  const lineElements = elements.filter((el) => el.type === "line");
  const nonLineElements = elements.filter(
    (el) => el.type !== "line" && el.parentColumnId === null
  );

  // Compute dragging bounds for alignment guides
  const draggingBounds = (() => {
    if (!isDragging || selectedIds.length === 0) return null;
    const draggedEl = elements.find((el) => el.id === selectedIds[0]);
    if (!draggedEl || draggedEl.x === null || draggedEl.y === null) return null;
    const w = draggedEl.width ?? 200;
    const h = draggedEl.height ?? 100;
    return {
      left: draggedEl.x,
      top: draggedEl.y,
      right: draggedEl.x + w,
      bottom: draggedEl.y + h,
      centerX: draggedEl.x + w / 2,
      centerY: draggedEl.y + h / 2,
    };
  })();

  return (
    <div
      ref={containerRef}
      className="relative overflow-hidden h-full"
      style={{
        cursor,
        backgroundColor: CANVAS.bg,
        backgroundImage:
          `radial-gradient(circle, ${CANVAS.gridDot} 1px, transparent 1px)`,
        backgroundSize: `${CANVAS.gridSize * zoom}px ${CANVAS.gridSize * zoom}px`,
        backgroundPosition: `${panX}px ${panY}px`,
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onClick={handleClick}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onContextMenu={handleContextMenuEvent}
    >
      {/* Transform layer: pointer-events-none so clicks reach the canvas container */}
      <div
        className="absolute pointer-events-none"
        style={{
          transformOrigin: "0 0",
          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
        }}
      >
        {/* SVG lines layer */}
        <svg
          className="absolute top-0 left-0 pointer-events-none"
          width="10000"
          height="10000"
          style={{ overflow: "visible" }}
        >
          {lineElements.map((lineEl) => {
            const fromElement = elements.find(
              (el) => el.id === lineEl.lineFromId
            );
            const toElement = elements.find(
              (el) => el.id === lineEl.lineToId
            );
            return (
              <LineElement
                key={lineEl.id}
                element={lineEl}
                fromElement={fromElement}
                toElement={toElement}
                isSelected={selectedIds.includes(lineEl.id)}
                onSelect={onSelect}
                onContextMenu={onContextMenu}
              />
            );
          })}
        </svg>

        {/* Elements layer */}
        {nonLineElements.map((el) => (
          <ElementWrapper
            key={el.id}
            element={el}
            isSelected={selectedIds.includes(el.id)}
            isEditing={editingElementId === el.id}
            zoom={zoom}
            onSelect={onSelect}
            onStartDrag={wrappedOnStartDrag}
            onResize={onResize}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
          >
            {renderElementContent(el)}
          </ElementWrapper>
        ))}

        {/* Alignment guides */}
        {isDragging && (
          <AlignmentGuides
            draggingBounds={draggingBounds}
            elements={elements}
            draggedId={selectedIds[0] ?? null}
            zoom={zoom}
          />
        )}
      </div>

      {/* Overlay (context menu, search panel, etc.) */}
      {renderOverlay}
    </div>
  );
}
