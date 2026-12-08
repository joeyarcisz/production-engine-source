"use client";

import { useCallback, useId } from "react";
import type { BoardElementData } from "../shared/board-types";
import { CANVAS, SELECTION, paperAccent } from "../shared/card-styles";
import { getEdgePoint, getElementBounds } from "../shared/board-utils";

interface LineElementProps {
  element: BoardElementData;
  fromElement: BoardElementData | undefined;
  toElement: BoardElementData | undefined;
  isSelected: boolean;
  onSelect: (id: string, addToSelection: boolean) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
}

export default function LineElement({
  element,
  fromElement,
  toElement,
  isSelected,
  onSelect,
  onContextMenu,
}: LineElementProps) {
  const markerId = useId();

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect(element.id, e.shiftKey);
    },
    [element.id, onSelect]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, element.id);
    },
    [element.id, onContextMenu]
  );

  if (!fromElement || !toElement) return null;

  const fromBounds = getElementBounds(fromElement);
  const toBounds = getElementBounds(toElement);

  const start = getEdgePoint(fromElement, toBounds.centerX, toBounds.centerY);
  const end = getEdgePoint(toElement, fromBounds.centerX, fromBounds.centerY);

  const lineColor = isSelected ? SELECTION.color : (paperAccent(element.color) ?? CANVAS.line);
  const lineStyle = element.lineStyle || "solid";

  const hasEndArrow = lineStyle === "arrow" || lineStyle === "double-arrow";
  const hasStartArrow = lineStyle === "double-arrow";

  const dashArray = lineStyle === "dashed" ? "4 4" : undefined;

  const startMarkerId = `${markerId}-start`;
  const endMarkerId = `${markerId}-end`;

  return (
    <g>
      {/* SVG defs for arrowhead markers */}
      {(hasEndArrow || hasStartArrow) && (
        <defs>
          {hasEndArrow && (
            <marker
              id={endMarkerId}
              markerWidth="10"
              markerHeight="7"
              refX="10"
              refY="3.5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <polygon points="0 0, 10 3.5, 0 7" fill={lineColor} />
            </marker>
          )}
          {hasStartArrow && (
            <marker
              id={startMarkerId}
              markerWidth="10"
              markerHeight="7"
              refX="0"
              refY="3.5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <polygon points="10 0, 0 3.5, 10 7" fill={lineColor} />
            </marker>
          )}
        </defs>
      )}

      {/* Invisible fat click target */}
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        strokeWidth={12}
        stroke="transparent"
        opacity={0}
        style={{ pointerEvents: "stroke", cursor: "pointer" }}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
      />

      {/* Visible line */}
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        strokeWidth={1.5}
        stroke={lineColor}
        strokeDasharray={dashArray}
        markerEnd={hasEndArrow ? `url(#${endMarkerId})` : undefined}
        markerStart={hasStartArrow ? `url(#${startMarkerId})` : undefined}
        style={{ pointerEvents: "none" }}
      />
    </g>
  );
}
