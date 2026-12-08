"use client";

import { getElementBounds } from "./board-utils";
import { CANVAS } from "./card-styles";

const TOLERANCE = 4;

interface DraggingBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

interface ElementLike {
  id: string;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
}

interface Guide {
  type: "vertical" | "horizontal";
  position: number;
}

interface AlignmentGuidesProps {
  draggingBounds: DraggingBounds | null;
  elements: ElementLike[];
  draggedId: string | null;
  zoom: number;
}

function computeGuides(
  draggingBounds: DraggingBounds,
  elements: ElementLike[],
  draggedId: string | null
): Guide[] {
  const guides: Guide[] = [];

  for (const el of elements) {
    if (el.id === draggedId) continue;
    if (el.x === null || el.y === null) continue;

    const b = getElementBounds(el);

    // Vertical guides (left/right/centerX alignment)
    const verticalPairs: Array<[number, number]> = [
      [draggingBounds.left, b.left],
      [draggingBounds.left, b.right],
      [draggingBounds.right, b.right],
      [draggingBounds.right, b.left],
      [draggingBounds.centerX, b.centerX],
    ];

    for (const [a, bVal] of verticalPairs) {
      if (Math.abs(a - bVal) <= TOLERANCE) {
        if (!guides.some((g) => g.type === "vertical" && g.position === bVal)) {
          guides.push({ type: "vertical", position: bVal });
        }
      }
    }

    // Horizontal guides (top/bottom/centerY alignment)
    const horizontalPairs: Array<[number, number]> = [
      [draggingBounds.top, b.top],
      [draggingBounds.top, b.bottom],
      [draggingBounds.bottom, b.bottom],
      [draggingBounds.bottom, b.top],
      [draggingBounds.centerY, b.centerY],
    ];

    for (const [a, bVal] of horizontalPairs) {
      if (Math.abs(a - bVal) <= TOLERANCE) {
        if (!guides.some((g) => g.type === "horizontal" && g.position === bVal)) {
          guides.push({ type: "horizontal", position: bVal });
        }
      }
    }
  }

  return guides;
}

export function AlignmentGuides({
  draggingBounds,
  elements,
  draggedId,
  zoom,
}: AlignmentGuidesProps) {
  if (!draggingBounds) return null;

  const guides = computeGuides(draggingBounds, elements, draggedId);

  if (guides.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0">
      {guides.map((guide) =>
        guide.type === "vertical" ? (
          <div
            key={`v-${guide.position}`}
            className="absolute top-0 bottom-0"
            style={{
              left: guide.position * zoom,
              width: 1,
              background: CANVAS.guide,
              opacity: 0.7,
            }}
          />
        ) : (
          <div
            key={`h-${guide.position}`}
            className="absolute left-0 right-0"
            style={{
              top: guide.position * zoom,
              height: 1,
              background: CANVAS.guide,
              opacity: 0.7,
            }}
          />
        )
      )}
    </div>
  );
}

export function getSnappedPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  allElements: ElementLike[],
  draggedId: string
): { x: number; y: number; guides: Guide[] } {
  const draggingBounds: DraggingBounds = {
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    centerX: x + width / 2,
    centerY: y + height / 2,
  };

  let snappedX = x;
  let snappedY = y;
  const guides: Guide[] = [];

  for (const el of allElements) {
    if (el.id === draggedId) continue;
    if (el.x === null || el.y === null) continue;

    const b = getElementBounds(el);

    // Check vertical snapping
    const verticalChecks: Array<{ dragging: number; target: number; offset: number }> = [
      { dragging: draggingBounds.left, target: b.left, offset: 0 },
      { dragging: draggingBounds.left, target: b.right, offset: 0 },
      { dragging: draggingBounds.right, target: b.right, offset: -width },
      { dragging: draggingBounds.right, target: b.left, offset: -width },
      { dragging: draggingBounds.centerX, target: b.centerX, offset: -width / 2 },
    ];

    for (const check of verticalChecks) {
      if (Math.abs(check.dragging - check.target) <= TOLERANCE) {
        snappedX = check.target + check.offset;
        if (!guides.some((g) => g.type === "vertical" && g.position === check.target)) {
          guides.push({ type: "vertical", position: check.target });
        }
        break;
      }
    }

    // Check horizontal snapping
    const horizontalChecks: Array<{ dragging: number; target: number; offset: number }> = [
      { dragging: draggingBounds.top, target: b.top, offset: 0 },
      { dragging: draggingBounds.top, target: b.bottom, offset: 0 },
      { dragging: draggingBounds.bottom, target: b.bottom, offset: -height },
      { dragging: draggingBounds.bottom, target: b.top, offset: -height },
      { dragging: draggingBounds.centerY, target: b.centerY, offset: -height / 2 },
    ];

    for (const check of horizontalChecks) {
      if (Math.abs(check.dragging - check.target) <= TOLERANCE) {
        snappedY = check.target + check.offset;
        if (!guides.some((g) => g.type === "horizontal" && g.position === check.target)) {
          guides.push({ type: "horizontal", position: check.target });
        }
        break;
      }
    }
  }

  return { x: snappedX, y: snappedY, guides };
}
