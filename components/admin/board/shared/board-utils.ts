import { BoardElementData } from "./board-types";

const GRID_SIZE = 12;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.0;
const FIT_PADDING = 100;

/**
 * Snap a value to the nearest grid increment (12px).
 */
export function snapToGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

/**
 * Convert screen (pointer) coordinates to canvas coordinates,
 * accounting for pan offset, zoom level, and canvas bounding rect.
 */
export function screenToCanvas(
  screenX: number,
  screenY: number,
  panX: number,
  panY: number,
  zoom: number,
  canvasRect: DOMRect
): { x: number; y: number } {
  return {
    x: (screenX - canvasRect.left - panX) / zoom,
    y: (screenY - canvasRect.top - panY) / zoom,
  };
}

/**
 * Clamp zoom level between MIN_ZOOM (0.25) and MAX_ZOOM (2.0).
 */
export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Return the axis-aligned bounding box for a board element.
 * Null x/y default to 0; null width defaults to 200; null height defaults to 100.
 */
export function getElementBounds(el: {
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
}): {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
} {
  const x = el.x ?? 0;
  const y = el.y ?? 0;
  const w = el.width ?? 200;
  const h = el.height ?? 100;

  return {
    left: x,
    top: y,
    right: x + w,
    bottom: y + h,
    centerX: x + w / 2,
    centerY: y + h / 2,
  };
}

/**
 * Calculate zoom and pan values so all placed elements fit within the viewport
 * with FIT_PADDING (100px) on each side. Elements without x/y coordinates are
 * excluded. Returns { zoom: 1, panX: 0, panY: 0 } when there are no placed elements.
 */
export function fitContentToView(
  elements: BoardElementData[],
  viewportWidth: number,
  viewportHeight: number
): { zoom: number; panX: number; panY: number } {
  const placed = elements.filter((el) => el.x !== null && el.y !== null);

  if (placed.length === 0) {
    return { zoom: 1, panX: 0, panY: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of placed) {
    const bounds = getElementBounds(el);
    if (bounds.left < minX) minX = bounds.left;
    if (bounds.top < minY) minY = bounds.top;
    if (bounds.right > maxX) maxX = bounds.right;
    if (bounds.bottom > maxY) maxY = bounds.bottom;
  }

  const contentWidth = maxX - minX;
  const contentHeight = maxY - minY;

  const availableWidth = viewportWidth - FIT_PADDING * 2;
  const availableHeight = viewportHeight - FIT_PADDING * 2;

  const scaleX = availableWidth / contentWidth;
  const scaleY = availableHeight / contentHeight;
  const zoom = clampZoom(Math.min(scaleX, scaleY));

  // Center the content in the viewport
  const scaledContentWidth = contentWidth * zoom;
  const scaledContentHeight = contentHeight * zoom;

  const panX = (viewportWidth - scaledContentWidth) / 2 - minX * zoom;
  const panY = (viewportHeight - scaledContentHeight) / 2 - minY * zoom;

  return { zoom, panX, panY };
}

/**
 * Convert a MIME type or file name extension into a short uppercase label
 * (e.g. "PDF", "DOC", "VID").
 */
export function getFileTypeLabel(
  fileType: string | null,
  fileName: string | null
): string {
  if (fileType) {
    if (fileType.startsWith("image/")) return "IMG";
    if (fileType.startsWith("video/")) return "VID";
    if (fileType.startsWith("audio/")) return "AUD";
    if (fileType === "application/pdf") return "PDF";
    if (
      fileType === "application/msword" ||
      fileType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
      return "DOC";
    if (
      fileType === "application/vnd.ms-excel" ||
      fileType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
      return "XLS";
    if (
      fileType === "application/vnd.ms-powerpoint" ||
      fileType === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    )
      return "PPT";
    if (fileType === "application/zip" || fileType === "application/x-zip-compressed")
      return "ZIP";
  }

  if (fileName) {
    const ext = fileName.split(".").pop()?.toLowerCase();
    switch (ext) {
      case "pdf":
        return "PDF";
      case "doc":
      case "docx":
        return "DOC";
      case "xls":
      case "xlsx":
      case "csv":
        return "XLS";
      case "ppt":
      case "pptx":
        return "PPT";
      case "zip":
      case "rar":
      case "7z":
      case "tar":
      case "gz":
        return "ZIP";
      case "mp4":
      case "mov":
      case "avi":
      case "mkv":
      case "webm":
        return "VID";
      case "mp3":
      case "wav":
      case "aac":
      case "flac":
      case "ogg":
        return "AUD";
      case "jpg":
      case "jpeg":
      case "png":
      case "gif":
      case "webp":
      case "svg":
      case "avif":
        return "IMG";
    }
  }

  return "FILE";
}

/**
 * Format a byte count as a human-readable string (B, KB, MB, GB).
 * Returns an empty string when bytes is null.
 */
export function formatFileSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Return true when the MIME type indicates an image file.
 */
export function isImageFile(fileType: string | null): boolean {
  if (!fileType) return false;
  return fileType.startsWith("image/");
}

/**
 * Find the closest point on an element's bounding box edge that lies along
 * the ray from the element's center toward (targetX, targetY).
 *
 * Used for computing line endpoints that terminate at the element boundary
 * rather than the element center.
 *
 * If the target is coincident with the element center, the top-edge midpoint
 * is returned as a fallback.
 */
export function getEdgePoint(
  el: { x: number | null; y: number | null; width: number | null; height: number | null },
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const bounds = getElementBounds(el);
  const { left, top, right, bottom, centerX, centerY } = bounds;

  const dx = targetX - centerX;
  const dy = targetY - centerY;

  // Fallback when target is at the element center
  if (dx === 0 && dy === 0) {
    return { x: centerX, y: top };
  }

  const halfW = (right - left) / 2;
  const halfH = (bottom - top) / 2;

  // Scale factor needed to reach each of the four edges along the ray
  // t = halfW / |dx|  →  hits left or right edge
  // t = halfH / |dy|  →  hits top or bottom edge
  // The smaller t is the one we want (nearest edge intersection).
  const tx = halfW / Math.abs(dx);
  const ty = halfH / Math.abs(dy);

  let edgeX: number;
  let edgeY: number;

  if (tx <= ty) {
    // Intersection is on the left or right edge
    edgeX = dx > 0 ? right : left;
    edgeY = centerY + dy * tx;
  } else {
    // Intersection is on the top or bottom edge
    edgeX = centerX + dx * ty;
    edgeY = dy > 0 ? bottom : top;
  }

  return { x: edgeX, y: edgeY };
}
