export type BoardElementType = "note" | "board" | "image" | "column" | "link" | "comment" | "file" | "line";
export type ToolType = BoardElementType;
export type LineStyle = "solid" | "dashed" | "arrow" | "double-arrow";

export interface BoardData {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  _count?: { elements: number; children: number };
}

export interface BoardElementData {
  id: string;
  boardId: string;
  type: BoardElementType;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  zIndex: number;
  title: string | null;
  content: string | null;
  color: string | null;
  url: string | null;
  fileUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  fileType: string | null;
  linkedBoardId: string | null;
  parentColumnId: string | null;
  columnChildren?: BoardElementData[];
  sortOrder: number;
  lineFromId: string | null;
  lineToId: string | null;
  lineStyle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardPath {
  id: string;
  title: string;
}

export interface UndoAction {
  type: "create" | "delete" | "move" | "resize" | "edit" | "reorder" | "color" | "line";
  elementSnapshots: BoardElementData[];
  boardId: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  elementId?: string;
}

export interface BoardState {
  currentBoardId: string;
  boardPath: BoardPath[];
  elements: BoardElementData[];
  boards: BoardData[];
  selectedIds: string[];
  zoom: number;
  panX: number;
  panY: number;
  activeTool: ToolType | null;
  editingElementId: string | null;
  clipboard: BoardElementData[];
  undoStack: UndoAction[];
  redoStack: UndoAction[];
  unsortedOpen: boolean;
  searchOpen: boolean;
  searchQuery: string;
  contextMenu: ContextMenuState | null;
  isDragging: boolean;
  isPanning: boolean;
  isLoading: boolean;
  error: string | null;
}

export const ELEMENT_COLORS = [
  { name: "Default", value: null },
  { name: "Blue", value: "#4488ff" },
  { name: "Green", value: "#44cc88" },
  { name: "Amber", value: "#c9a84c" },
  { name: "Red", value: "#c95050" },
  { name: "Purple", value: "#9b7fff" },
  { name: "Teal", value: "#5fb8b8" },
  { name: "Pink", value: "#c95090" },
] as const;

export const ELEMENT_DEFAULTS: Record<BoardElementType, { width: number; height: number }> = {
  note: { width: 240, height: 140 },
  board: { width: 220, height: 72 },
  image: { width: 280, height: 200 },
  column: { width: 260, height: 300 },
  link: { width: 240, height: 200 },
  comment: { width: 200, height: 80 },
  file: { width: 220, height: 72 },
  line: { width: 0, height: 0 },
};
