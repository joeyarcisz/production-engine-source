"use client";

/* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/preserve-manual-memoization --
   GLM Admin clone (module 3): the donor client component is kept VERBATIM;
   PE's stricter compiler rules flag the donor patterns. Revisit per-component
   when the clone stabilizes. */

import Link from "next/link";
import { toast } from "sonner";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { useState, useEffect, useCallback, useRef } from "react";
import { uploadLinkedFile } from "@/lib/private-blob-upload-client";
import type {
  BoardElementData,
  BoardData,
  BoardPath,
  ToolType,
  BoardElementType,
  ContextMenuState,
  UndoAction,
} from "@/components/admin/board/shared/board-types";
import { ELEMENT_DEFAULTS } from "@/components/admin/board/shared/board-types";
import {
  snapToGrid,
  clampZoom,
  fitContentToView,
} from "@/components/admin/board/shared/board-utils";
import BoardToolbar from "@/components/admin/board/BoardToolbar";
import BoardTopBar from "@/components/admin/board/BoardTopBar";
import BoardCanvas from "@/components/admin/board/BoardCanvas";
import BoardContextMenu from "@/components/admin/board/BoardContextMenu";
import BoardUnsortedTray from "@/components/admin/board/BoardUnsortedTray";
import BoardSearch from "@/components/admin/board/BoardSearch";
import Lightbox from "@/components/admin/board/shared/Lightbox";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface BoardPageClientProps {
  projectId: string;
  projectTitle: string;
}

export default function BoardPageClient({ projectId, projectTitle }: BoardPageClientProps) {
  // A closed job's board renders read-only: pan, zoom, board switching and
  // opening links still work, but nothing that creates, moves, resizes,
  // edits, pastes, drops or deletes is allowed to take effect. The write
  // routes behind these calls refuse a closed project on their own
  // (refuseIfProjectClosed in lib/wrap-access.ts), so this is belt-and-braces
  // for the producer's own UI, not the actual enforcement boundary.
  const closed = useProjectClosed();

  // ── State ──────────────────────────────────────────────────────────
  const [currentBoardId, setCurrentBoardId] = useState<string>("");
  const [boardPath, setBoardPath] = useState<BoardPath[]>([]);
  const [elements, setElements] = useState<BoardElementData[]>([]);
  const [boards, setBoards] = useState<BoardData[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [activeTool, setActiveTool] = useState<ToolType | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<BoardElementData[]>([]);
  const [, setUndoStack] = useState<UndoAction[]>([]);
  const [, setRedoStack] = useState<UndoAction[]>([]);
  const [unsortedOpen, setUnsortedOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isTrashHighlighted, setIsTrashHighlighted] = useState(false);
  const [lightboxImageId, setLightboxImageId] = useState<string | null>(null);
  // A board that failed to load used to leave the PREVIOUS board's elements on
  // the canvas while the breadcrumb and currentBoardId had already moved on.
  // This carries the failure so the canvas region can say so instead.
  const [boardLoadError, setBoardLoadError] = useState<string | null>(null);
  const [boardLoadRetrying, setBoardLoadRetrying] = useState(false);
  // Edits that are on screen but are NOT on the server. See updateElement for
  // why these are surfaced rather than reverted.
  const [failedWrites, setFailedWrites] = useState<
    Map<string, { boardId: string; updates: Partial<BoardElementData> }>
  >(new Map());
  const [retryingWrites, setRetryingWrites] = useState(false);

  const dragStartRef = useRef<{
    ids: string[];
    startX: number;
    startY: number;
    origPositions: Map<string, { x: number; y: number }>;
  } | null>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const arrowDebounceRef = useRef<NodeJS.Timeout | null>(null);
  // Positions captured at the START of an arrow-key nudge burst, so a failed
  // batch save can put the elements back where they actually are on the server.
  const arrowOrigPositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const initRef = useRef(false);
  const elementsRef = useRef<BoardElementData[]>([]);

  // Keep elementsRef in sync for arrow key debounce reads
  elementsRef.current = elements;

  // ── API helper ────────────────────────────────────────────────────
  const api = useCallback(
    (path: string, options?: RequestInit) =>
      fetch(`/api/production/projects/${projectId}${path}`, {
        credentials: "include",
        ...options,
      }),
    [projectId]
  );

  // ── Unsaved-write bookkeeping ─────────────────────────────────────
  // Every element write on this board is optimistic: state changes first, the
  // request follows. When the request fails the producer has to be told, and
  // one toast id is shared across all of them so a drag or paste that touches
  // forty elements produces one message, not forty.
  const markWriteFailed = useCallback(
    (id: string, updates: Partial<BoardElementData>, boardId: string) => {
      setFailedWrites((prev) => {
        const next = new Map(prev);
        const existing = next.get(id);
        next.set(id, { boardId, updates: { ...(existing?.updates ?? {}), ...updates } });
        return next;
      });
      toast.error("Could not save a board edit. It is on your screen but not on the server.", {
        id: "board-element-write",
      });
    },
    []
  );

  const markWriteSaved = useCallback((id: string) => {
    setFailedWrites((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const retryFailedWrites = useCallback(async () => {
    if (closed) return;
    const entries = Array.from(failedWrites.entries());
    if (entries.length === 0) return;
    setRetryingWrites(true);
    let stillFailing = 0;
    for (const [id, entry] of entries) {
      try {
        const res = await api(`/boards/${entry.boardId}/elements/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry.updates),
        });
        if (!res.ok) throw new Error("Element update failed");
        markWriteSaved(id);
      } catch {
        stillFailing += 1;
      }
    }
    setRetryingWrites(false);
    if (stillFailing > 0) {
      toast.error("Some board edits still could not be saved. Try again.", {
        id: "board-element-write",
      });
    } else {
      toast.success("Board edits saved.");
    }
  }, [api, failedWrites, markWriteSaved, closed]);

  // ── Initialization ─────────────────────────────────────────────────
  const initialize = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      const boardsRes = await api("/boards");
      if (!boardsRes.ok) throw new ApiMessageError(await readApiError(boardsRes, "Boards could not be loaded. Try again."));
      let allBoards: BoardData[] = await boardsRes.json();

      let rootBoard = allBoards.find((b) => b.parentId === null);
      if (!rootBoard) {
        const createRes = await api("/boards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: projectTitle }),
        });
        if (!createRes.ok) throw new ApiMessageError(await readApiError(createRes, "The board could not be created. Try again."));
        rootBoard = await createRes.json();

        const refreshRes = await api("/boards");
        // failure-honesty: silent because the root board was just created and
        // is already held in rootBoard; this refresh only repopulates the
        // sibling-board lookup, which on a brand-new root board is empty and
        // is rebuilt on the next loadBoard. Nothing the producer can see
        // changes, and nothing they authored is lost.
        if (refreshRes.ok) allBoards = await refreshRes.json();
      }

      if (!rootBoard) throw new Error("No root board available");

      setCurrentBoardId(rootBoard.id);
      setBoardPath([{ id: rootBoard.id, title: rootBoard.title }]);

      const boardDataRes = await api(`/boards/${rootBoard.id}`);
      if (!boardDataRes.ok) throw new ApiMessageError(await readApiError(boardDataRes, "The board could not be loaded. Try again."));
      const boardData = await boardDataRes.json();

      setElements(boardData.elements ?? []);
      setBoards(allBoards);
      setIsLoading(false);
    } catch (err) {
      setError(displayErrorMessage(err, "The board could not be loaded. Try again."));
      setIsLoading(false);
    }
  }, [api, projectTitle]);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    initialize();
  }, [initialize]);

  // ── Core Functions ─────────────────────────────────────────────────

  // A failed board load used to do nothing at all: elements state kept the
  // PREVIOUS board's contents while boardPath and currentBoardId had already
  // moved to the new board, so the producer read another board's cards under
  // the wrong breadcrumb and any new element landed on the board they could
  // not see. On failure this now clears the canvas and says why, which is the
  // load class: an inline notice inside the region, with a retry.
  const loadBoard = useCallback(
    async (boardId: string) => {
      setBoardLoadRetrying(true);
      try {
        const res = await api(`/boards/${boardId}`);
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "This board could not be loaded."));
        }
        const data = await res.json();
        setElements(data.elements ?? []);
        setBoardLoadError(null);

        const boardsRes = await api("/boards");
        // failure-honesty: silent because the board list already on screen is
        // the last good one; the elements the producer came here to see loaded
        // fine, and this list is refetched on every board change.
        if (boardsRes.ok) setBoards(await boardsRes.json());

        setSelectedIds([]);
        setEditingElementId(null);
        setContextMenu(null);
      } catch (err) {
        setElements([]);
        setSelectedIds([]);
        setEditingElementId(null);
        setContextMenu(null);
        setBoardLoadError(loadFailureMessage(err, "this board"));
      } finally {
        setBoardLoadRetrying(false);
      }
    },
    [api]
  );

  const createElement = useCallback(
    async (type: BoardElementType, x: number, y: number, extra?: Partial<BoardElementData>) => {
      // Closed job: every path that adds something to the board runs through
      // here (toolbar, paste, duplicate, file drop), so one guard covers all
      // of them.
      if (closed) return null;
      try {
        const defaults = ELEMENT_DEFAULTS[type];
        const res = await api(`/boards/${currentBoardId}/elements`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, x, y, width: defaults.width, height: defaults.height, ...extra }),
        });
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "Could not add the element. Try again."));
        }
        const newElement: BoardElementData = await res.json();

        setElements((prev) => [...prev, newElement]);
        setUndoStack((prev) => [...prev, { type: "create", elementSnapshots: [newElement], boardId: currentBoardId }]);
        setRedoStack([]);

        if (type === "note" || type === "comment") setEditingElementId(newElement.id);
        if (type === "board") {
          const boardsRes = await api("/boards");
          // failure-honesty: silent because the nested board itself was
          // created and is on the canvas; this list only feeds double-click
          // navigation, and loadBoard refetches it the next time the producer
          // moves between boards.
          if (boardsRes.ok) setBoards(await boardsRes.json());
        }

        return newElement;
      } catch (err) {
        // The producer clicked a tool, pasted, or dropped a file and no element
        // appeared. Returning null used to be the whole story. One shared toast
        // id keeps a 40-element paste to a single message.
        toast.error(displayErrorMessage(err, "Could not add the element. Try again."), {
          id: "board-element-create",
        });
        return null;
      }
    },
    [api, currentBoardId, closed]
  );

  // The worst of the silent writes. The local edit landed first, the PATCH was
  // debounced behind it, the response status was never read, and the catch said
  // "Optimistic update already applied". A note typed during a shoot read as
  // saved until the page was reloaded and the words were gone.
  //
  // Reverting is the wrong repair HERE: this is the autosave behind a note the
  // producer is still typing into, and rolling the text back would delete the
  // sentence they just wrote to tell them it was not saved. Losing their work
  // to report a failure is worse than the failure. So the text stays on screen
  // and the failure is carried by an explicit, persistent unsaved notice plus a
  // toast, and the notice can resend. Sites where nothing is lost by reverting
  // (deletes, drags, arrow nudges) do revert.
  const updateElement = useCallback(
    (id: string, updates: Partial<BoardElementData>) => {
      // Closed job: no edit, resize, move, reparent, or color change reaches
      // the board (this is also how the drag/column-drop handlers below stay
      // inert, since they write through here).
      if (closed) return;
      setElements((prev) => prev.map((el) => (el.id === id ? { ...el, ...updates } : el)));
      const boardId = currentBoardId;
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        try {
          const res = await api(`/boards/${boardId}/elements/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(updates),
          });
          if (!res.ok) throw new Error("Element update failed");
          markWriteSaved(id);
        } catch {
          markWriteFailed(id, updates, boardId);
        }
      }, 300);
    },
    [api, currentBoardId, markWriteFailed, markWriteSaved, closed]
  );

  const deleteElements = useCallback(
    async (ids: string[]) => {
      if (closed || ids.length === 0) return;
      const snapshots = ids.map((id) => elements.find((el) => el.id === id)).filter((el): el is BoardElementData => el !== undefined);
      setElements((prev) => prev.filter((el) => !ids.includes(el.id)));
      setSelectedIds([]);

      // Elements vanished from the board first and the DELETE followed. A
      // failure was swallowed and the status was never read, so an element that
      // still existed on the server looked deleted until the next reload put it
      // back with no explanation. Reverting costs the producer nothing here:
      // the element is still on the server, so showing it again is the truth.
      const failedIds: string[] = [];
      for (const id of ids) {
        try {
          const res = await api(`/boards/${currentBoardId}/elements/${id}`, { method: "DELETE" });
          if (!res.ok) throw new Error("Element delete failed");
        } catch {
          failedIds.push(id);
        }
      }

      if (failedIds.length > 0) {
        const restored = snapshots.filter((el) => failedIds.includes(el.id));
        setElements((prev) => [
          ...prev,
          ...restored.filter((el) => !prev.some((p) => p.id === el.id)),
        ]);
        toast.error(
          failedIds.length === 1
            ? "Could not delete that element. It is back on the board."
            : `Could not delete ${failedIds.length} elements. They are back on the board.`,
          { id: "board-element-delete" }
        );
      }

      const deleted = snapshots.filter((el) => !failedIds.includes(el.id));
      if (deleted.length > 0) {
        setUndoStack((prev) => [...prev, { type: "delete", elementSnapshots: deleted, boardId: currentBoardId }]);
        setRedoStack([]);
      }
    },
    [api, currentBoardId, elements, closed]
  );

  const handleSelect = useCallback((id: string, addToSelection: boolean) => {
    if (addToSelection) {
      setSelectedIds((prev) => prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]);
    } else {
      setSelectedIds([id]);
    }
  }, []);

  const handleStartDrag = useCallback(
    (id: string, startX: number, startY: number) => {
      // Closed job: never enter a drag. Selecting to view still works
      // (handleSelect above), it just doesn't arm the move.
      if (closed) return;
      const ids = selectedIds.includes(id) ? selectedIds : [id];
      if (!selectedIds.includes(id)) setSelectedIds([id]);

      const origPositions = new Map<string, { x: number; y: number }>();
      for (const eid of ids) {
        const el = elements.find((e) => e.id === eid);
        if (el) origPositions.set(eid, { x: el.x ?? 0, y: el.y ?? 0 });
      }

      setIsDragging(true);
      dragStartRef.current = { ids, startX, startY, origPositions };
    },
    [selectedIds, elements, closed]
  );

  const handleDrag = useCallback((deltaX: number, deltaY: number) => {
    if (!dragStartRef.current) return;
    const { ids, origPositions } = dragStartRef.current;
    setElements((prev) =>
      prev.map((el) => {
        if (!ids.includes(el.id)) return el;
        const orig = origPositions.get(el.id);
        if (!orig) return el;
        return { ...el, x: snapToGrid(orig.x + deltaX), y: snapToGrid(orig.y + deltaY) };
      })
    );
  }, []);

  const handleEndDrag = useCallback(async () => {
    if (!dragStartRef.current) return;
    const { ids, origPositions } = dragStartRef.current;
    setIsDragging(false);

    // Check if any dragged element was dropped over a column
    const columns = elements.filter((el) => el.type === "column" && el.x !== null && el.y !== null);
    for (const eid of ids) {
      const el = elements.find((e) => e.id === eid);
      if (!el || el.type === "column" || el.x === null || el.y === null) continue;
      // Don't drop a column into itself
      const elCenterX = el.x + (el.width ?? 200) / 2;
      const elCenterY = el.y + (el.height ?? 100) / 2;

      for (const col of columns) {
        if (col.id === eid) continue; // Don't drop into self
        const colX = col.x ?? 0;
        const colY = col.y ?? 0;
        const colW = col.width ?? 260;
        const colH = col.height ?? 300;

        if (elCenterX >= colX && elCenterX <= colX + colW && elCenterY >= colY && elCenterY <= colY + colH) {
          // Element was dropped over this column: move it into the column
          updateElement(eid, { parentColumnId: col.id, x: null, y: null } as Partial<BoardElementData>);
          dragStartRef.current = null;
          return; // Done: element moved into column
        }
      }
    }

    const updates: { id: string; x: number; y: number }[] = [];
    const snapshots: BoardElementData[] = [];
    let moved = false;

    for (const eid of ids) {
      const el = elements.find((e) => e.id === eid);
      const orig = origPositions.get(eid);
      if (el && orig && ((el.x ?? 0) !== orig.x || (el.y ?? 0) !== orig.y)) {
        moved = true;
        updates.push({ id: eid, x: el.x ?? 0, y: el.y ?? 0 });
        snapshots.push({ ...el, x: orig.x, y: orig.y });
      }
    }

    if (moved) {
      // The drop was applied to state during the drag and the batch PATCH went
      // out afterwards with its status unread, so a failed save left the cards
      // sitting in their new arrangement until a reload snapped them back.
      // Reverting loses nothing the producer typed, so the positions go back to
      // where the server actually has them and one toast covers the whole drag.
      try {
        const res = await api(`/boards/${currentBoardId}/elements/batch`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updates }),
        });
        if (!res.ok) throw new Error("Batch position update failed");
        setUndoStack((prev) => [...prev, { type: "move", elementSnapshots: snapshots, boardId: currentBoardId }]);
        setRedoStack([]);
      } catch {
        const origById = new Map<string, { x: number | null; y: number | null }>(
          snapshots.map((el) => [el.id, { x: el.x, y: el.y }])
        );
        setElements((prev) =>
          prev.map((el) => {
            const orig = origById.get(el.id);
            return orig ? { ...el, x: orig.x, y: orig.y } : el;
          })
        );
        toast.error(
          updates.length === 1
            ? "Could not save the new position. The element moved back."
            : `Could not save the new positions. ${updates.length} elements moved back.`,
          { id: "board-element-move" }
        );
      }
    }

    dragStartRef.current = null;
  }, [api, currentBoardId, elements, updateElement]);

  // Fires on every mousemove of a resize, so reverting would fight the handle
  // the producer is still holding. The new size stays and the failure is
  // carried by the unsaved notice, which resends the last size on retry. A
  // later mousemove that succeeds clears the element from that notice.
  const handleResize = useCallback(
    (id: string, width: number, height: number) => {
      // Closed job: the handle can still be grabbed (an element stays
      // selectable to view), but the drag never changes the size.
      if (closed) return;
      setElements((prev) => prev.map((e) => (e.id === id ? { ...e, width, height } : e)));
      const boardId = currentBoardId;
      api(`/boards/${boardId}/elements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ width, height }),
      })
        .then((res) => {
          if (!res.ok) throw new Error("Element resize failed");
          markWriteSaved(id);
        })
        .catch(() => markWriteFailed(id, { width, height }, boardId));
    },
    [api, currentBoardId, markWriteFailed, markWriteSaved, closed]
  );

  const handleDoubleClick = useCallback(
    (id: string) => {
      const element = elements.find((e) => e.id === id);
      if (!element) return;
      if (element.type === "board" && element.linkedBoardId) {
        navigateToBoard(element.linkedBoardId);
      } else if (element.type === "image" && element.fileUrl) {
        setLightboxImageId(id);
      } else if (!closed) {
        // Closed job: board switching and opening the lightbox above still
        // work (view actions); entering inline text edit does not.
        setEditingElementId(id);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [elements, boards, closed]
  );

  const navigateToBoard = useCallback(
    (boardId: string) => {
      const board = boards.find((b) => b.id === boardId);
      if (!board) return;
      setBoardPath((prev) => {
        if (prev.some((p) => p.id === boardId)) return prev;
        return [...prev, { id: board.id, title: board.title }];
      });
      loadBoard(boardId);
      setCurrentBoardId(boardId);
    },
    [boards, loadBoard]
  );

  const navigateUp = useCallback(
    (targetBoardId: string) => {
      const index = boardPath.findIndex((p) => p.id === targetBoardId);
      if (index < 0) return;
      setBoardPath((prev) => prev.slice(0, index + 1));
      loadBoard(targetBoardId);
      setCurrentBoardId(targetBoardId);
    },
    [boardPath, loadBoard]
  );

  const handleZoom = useCallback(
    (newZoom: number, centerX: number, centerY: number) => {
      const zoomFactor = newZoom / zoom;
      setPanX(centerX - (centerX - panX) * zoomFactor);
      setPanY(centerY - (centerY - panY) * zoomFactor);
      setZoom(newZoom);
    },
    [zoom, panX, panY]
  );

  const handleFitToContent = useCallback(() => {
    const container = canvasContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const result = fitContentToView(elements, rect.width, rect.height);
    setZoom(result.zoom);
    setPanX(result.panX);
    setPanY(result.panY);
  }, [elements]);

  const duplicateElements = useCallback(
    async (ids: string[]) => {
      if (closed) return;
      for (const id of ids) {
        const el = elements.find((e) => e.id === id);
        if (!el) continue;
        await createElement(el.type, (el.x ?? 0) + 20, (el.y ?? 0) + 20, {
          title: el.title,
          content: el.content,
          color: el.color,
          width: el.width,
          height: el.height,
          url: el.url,
        });
      }
    },
    [elements, createElement, closed]
  );

  const handleFileDrop = useCallback(
    async (files: FileList, x: number, y: number) => {
      if (closed) return;
      const fileArray = Array.from(files);
      // Collected across the whole drop so ten failed files are one message.
      const failedUploads: string[] = [];
      for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        const isImage = file.type.startsWith("image/");
        const type: BoardElementType = isImage ? "image" : "file";
        const offsetX = x + (i % 3) * 280;
        const offsetY = y + Math.floor(i / 3) * 220;

        const el = await createElement(type, offsetX, offsetY, {
          title: file.name,
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
        });

        if (el) {
          try {
            const blob = await uploadLinkedFile(file, file.name, {
              handleUploadUrl: `/api/production/projects/${projectId}/boards/upload`,
            });
            updateElement(el.id, { fileUrl: blob.url });
          } catch {
            // The card was created and the file was not. Without this the
            // producer got a card that looked placed and would open to nothing.
            failedUploads.push(file.name);
          }
        }
      }

      if (failedUploads.length > 0) {
        toast.error(
          failedUploads.length === 1
            ? `Could not upload ${failedUploads[0]}. Its card is on the board with no file; drop the file again.`
            : `Could not upload ${failedUploads.length} files. Their cards are on the board with no files; drop the files again.`,
          { id: "board-file-upload" }
        );
      }
    },
    [createElement, updateElement, projectId, closed]
  );

  const handleContextMenu = useCallback((e: React.MouseEvent, elementId?: string) => {
    // Closed job: the menu is nothing but write actions (edit, duplicate,
    // color, reorder, delete, new, paste), so it never opens.
    if (closed) return;
    setContextMenu({ x: e.clientX, y: e.clientY, elementId });
  }, [closed]);

  const handleDropIntoColumn = useCallback(
    (elementId: string, columnId: string) => {
      if (closed) return;
      updateElement(elementId, { parentColumnId: columnId, x: null, y: null } as Partial<BoardElementData>);
    },
    [updateElement, closed]
  );

  const handleFileDropInColumn = useCallback(
    async (files: FileList, columnId: string) => {
      if (closed) return;
      const fileArray = Array.from(files);
      // Collected across the whole drop so ten failed files are one message.
      const failedUploads: string[] = [];
      for (const file of fileArray) {
        const isImage = file.type.startsWith("image/");
        const type: BoardElementType = isImage ? "image" : "file";

        // Create element with null x/y and parentColumnId to place inside column
        const el = await createElement(type, 0, 0, {
          title: file.name,
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
          parentColumnId: columnId,
        });

        if (el) {
          // Move into column (set parentColumnId, null out x/y)
          updateElement(el.id, { parentColumnId: columnId, x: null, y: null } as Partial<BoardElementData>);

          try {
            const blob = await uploadLinkedFile(file, file.name, {
              handleUploadUrl: `/api/production/projects/${projectId}/boards/upload`,
            });
            updateElement(el.id, { fileUrl: blob.url });
          } catch {
            // The card was created inside the column and the file was not.
            failedUploads.push(file.name);
          }
        }
      }

      if (failedUploads.length > 0) {
        toast.error(
          failedUploads.length === 1
            ? `Could not upload ${failedUploads[0]}. Its card is in the column with no file; drop the file again.`
            : `Could not upload ${failedUploads.length} files. Their cards are in the column with no files; drop the files again.`,
          { id: "board-file-upload" }
        );
      }
    },
    [createElement, updateElement, projectId, closed]
  );

  const handlePaste = useCallback(() => {
    if (closed || clipboard.length === 0) return;
    for (const el of clipboard) {
      createElement(el.type, (el.x ?? 0) + 20, (el.y ?? 0) + 20, {
        title: el.title,
        content: el.content,
        color: el.color,
        width: el.width,
        height: el.height,
        url: el.url,
      });
    }
  }, [clipboard, createElement, closed]);

  // ── Keyboard shortcuts ─────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isEditing = editingElementId !== null;
      const activeEl = document.activeElement;
      const isInput = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement || (activeEl as HTMLElement)?.isContentEditable;

      if (e.key === "Escape") {
        setEditingElementId(null);
        setSelectedIds([]);
        setActiveTool(null);
        setSearchOpen(false);
        setContextMenu(null);
        return;
      }

      if (isEditing || isInput) return;

      const meta = e.metaKey || e.ctrlKey;

      if (meta && e.key === "z" && e.shiftKey) {
        e.preventDefault();
        // redo - simplified for now
      } else if (meta && e.key === "z") {
        e.preventDefault();
        // undo - simplified for now
      } else if (meta && e.key === "c") {
        e.preventDefault();
        const copied = selectedIds.map((id) => elements.find((el) => el.id === id)).filter((el): el is BoardElementData => el !== undefined);
        setClipboard(copied);
      } else if (meta && e.key === "v") {
        e.preventDefault();
        handlePaste();
      } else if (meta && e.key === "d") {
        e.preventDefault();
        duplicateElements(selectedIds);
      } else if (meta && e.key === "a") {
        e.preventDefault();
        setSelectedIds(elements.filter((el) => el.parentColumnId === null && el.type !== "line").map((el) => el.id));
      } else if (meta && e.key === "f") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIds.length > 0) deleteElements(selectedIds);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        // Closed job: no nudge, so nothing to save either.
        if (selectedIds.length > 0 && !closed) {
          e.preventDefault();
          const step = e.shiftKey ? 12 : 1;
          const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
          const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;

          // Remember where each element sat before the burst started, so a
          // failed save can put it back where the server actually has it.
          for (const sid of selectedIds) {
            if (arrowOrigPositionsRef.current.has(sid)) continue;
            const el = elementsRef.current.find((candidate) => candidate.id === sid);
            if (el && el.x !== null && el.y !== null) {
              arrowOrigPositionsRef.current.set(sid, { x: el.x, y: el.y });
            }
          }

          setElements((prev) =>
            prev.map((el) => selectedIds.includes(el.id) ? { ...el, x: (el.x ?? 0) + dx, y: (el.y ?? 0) + dy } : el)
          );

          // Debounce position save after arrow key moves
          if (arrowDebounceRef.current) clearTimeout(arrowDebounceRef.current);
          const idsToSave = [...selectedIds];
          arrowDebounceRef.current = setTimeout(async () => {
            const currentElements = elementsRef.current;
            const updates: { id: string; x: number; y: number }[] = [];
            for (const sid of idsToSave) {
              const el = currentElements.find((e) => e.id === sid);
              if (el && el.x !== null && el.y !== null) {
                updates.push({ id: sid, x: el.x, y: el.y });
              }
            }
            if (updates.length > 0) {
              // Same lie as the drag save: the nudge was on screen, the batch
              // PATCH status was never read, and a failure left the elements
              // sitting somewhere the server had never heard of.
              try {
                const res = await api(`/boards/${currentBoardId}/elements/batch`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ updates }),
                });
                if (!res.ok) throw new Error("Batch position update failed");
                arrowOrigPositionsRef.current = new Map();
              } catch {
                const origs = arrowOrigPositionsRef.current;
                setElements((prev) =>
                  prev.map((el) => {
                    const orig = origs.get(el.id);
                    return orig ? { ...el, x: orig.x, y: orig.y } : el;
                  })
                );
                arrowOrigPositionsRef.current = new Map();
                toast.error(
                  updates.length === 1
                    ? "Could not save the new position. The element moved back."
                    : `Could not save the new positions. ${updates.length} elements moved back.`,
                  { id: "board-element-move" }
                );
              }
            }
          }, 500);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editingElementId, selectedIds, elements, clipboard, handlePaste, duplicateElements, deleteElements, api, currentBoardId, closed]);

  // ── Clipboard image paste ───────────────────────────────────────────
  useEffect(() => {
    const handleClipboardPaste = async (e: ClipboardEvent) => {
      // Closed job: no pasted image lands on the board.
      if (closed) return;
      // Skip if editing text (user is typing in an input/contenteditable)
      if (editingElementId) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active as HTMLElement)?.isContentEditable
      )
        return;

      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const file = item.getAsFile();
          if (!file) continue;

          // Calculate center of viewport in canvas coords
          const centerX =
            (-panX + (canvasContainerRef.current?.clientWidth ?? window.innerWidth) / 2) / zoom;
          const centerY =
            (-panY + (canvasContainerRef.current?.clientHeight ?? window.innerHeight) / 2) / zoom;

          const el = await createElement("image", centerX - 140, centerY - 100, {
            title: "Pasted image",
            fileName: `pasted-${Date.now()}.png`,
            fileSize: file.size,
            fileType: file.type,
          });

          if (el) {
            try {
              const blob = await uploadLinkedFile(file, file.name || `paste-${Date.now()}.png`, {
                handleUploadUrl: `/api/production/projects/${projectId}/boards/upload`,
              });
              updateElement(el.id, { fileUrl: blob.url });
            } catch {
              // The card was created and the pasted image was not uploaded, so
              // the producer had an empty image card and no reason for it.
              toast.error(
                "Could not upload the pasted image. Its card is on the board with no image; paste it again.",
                { id: "board-file-upload" }
              );
            }
          }
          break; // Only handle first image
        }
      }
    };

    window.addEventListener("paste", handleClipboardPaste);
    return () => window.removeEventListener("paste", handleClipboardPaste);
  }, [editingElementId, panX, panY, zoom, createElement, updateElement, projectId, closed]);

  // ── Render ─────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="project-shell-fill admin-paper board-paper flex">
        <div className="w-14 bg-black border-r border-card-border" />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-muted text-xs uppercase tracking-widest">Loading board...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="project-shell-fill admin-paper board-paper flex items-center justify-center p-8">
        <div className="text-center">
          <p className="text-amber-300 text-sm mb-3">{error}</p>
          <button
            onClick={() => { setError(null); initRef.current = false; setIsLoading(true); initialize(); }}
            className="text-[11px] uppercase tracking-widest border px-4 py-2 rounded cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="project-shell-fill admin-paper board-paper flex">
      {/* Closed job: the toolbar is nothing but tools for adding to the
          board, so it is left out rather than shown disabled. The rail
          placeholder keeps the layout the loading state already uses. */}
      {closed ? (
        <div className="w-14 bg-black border-r border-card-border flex-shrink-0" />
      ) : (
        <BoardToolbar
          activeTool={activeTool}
          onToolSelect={setActiveTool}
          onTrashHover={setIsTrashHighlighted}
          isTrashHighlighted={isTrashHighlighted}
        />
      )}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Back to project link */}
        <div className="h-10 flex items-center px-4 bg-black border-b border-card-border flex-shrink-0">
          <Link
            href={`/app/production/projects/${projectId}`}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
          >
            &larr; Back to {projectTitle}
          </Link>
        </div>
        <div ref={canvasContainerRef} className="flex-1 relative overflow-hidden">
          <BoardTopBar
            boardPath={boardPath}
            zoom={zoom}
            onNavigateUp={navigateUp}
            onZoomIn={() => setZoom((prev) => clampZoom(prev + 0.1))}
            onZoomOut={() => setZoom((prev) => clampZoom(prev - 0.1))}
            onFitToContent={handleFitToContent}
          />
          <BoardCanvas
            elements={elements}
            boards={boards}
            selectedIds={selectedIds}
            zoom={zoom}
            panX={panX}
            panY={panY}
            activeTool={activeTool}
            editingElementId={editingElementId}
            isDragging={isDragging}
            isPanning={isPanning}
            contextMenu={contextMenu}
            onSelect={handleSelect}
            onClearSelection={() => { setSelectedIds([]); setEditingElementId(null); }}
            onStartDrag={handleStartDrag}
            onDrag={handleDrag}
            onEndDrag={handleEndDrag}
            onResize={handleResize}
            onDoubleClick={handleDoubleClick}
            onCreateElement={createElement}
            onUpdateElement={updateElement}
            onNavigateToBoard={navigateToBoard}
            onDropIntoColumn={handleDropIntoColumn}
            onFileDropInColumn={handleFileDropInColumn}
            onFileDrop={handleFileDrop}
            onPanStart={() => setIsPanning(true)}
            onPan={(dx, dy) => { setPanX((p) => p + dx); setPanY((p) => p + dy); }}
            onPanEnd={() => setIsPanning(false)}
            onZoom={handleZoom}
            onContextMenu={handleContextMenu}
            onToolUsed={() => setActiveTool(null)}
          />
          <BoardUnsortedTray
            isOpen={unsortedOpen}
            onToggle={() => setUnsortedOpen((prev) => !prev)}
            elements={elements.filter((e) => e.x === null && e.y === null && e.parentColumnId === null)}
            onDragStart={(id) => handleStartDrag(id, 0, 0)}
          />
          {/* The notice REPLACES the empty state on a failed load. The empty
              state below is onboarding copy for a board with nothing on it and
              is left exactly as it was. */}
          {boardLoadError ? (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              {/* Stock under the notice: paper tints it red, and that tint
                  over the bare ground dropped its muted line to 3.95:1. */}
              <div className="w-full max-w-md bg-black">
                <LoadFailureNotice
                  what="this board"
                  detail={boardLoadError}
                  retrying={boardLoadRetrying}
                  onRetry={() => { if (currentBoardId) void loadBoard(currentBoardId); }}
                />
              </div>
            </div>
          ) : elements.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-center">
                <svg className="mx-auto mb-3" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#8d8069" strokeWidth="1.5">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <rect x="7" y="7" width="10" height="10" rx="1" />
                </svg>
                <p className="text-[13px] text-muted">Drop elements here, or add one from the toolbar</p>
              </div>
            </div>
          ) : null}

          {/* Writes that are on screen but not on the server. A toast is gone
              in seconds; this stays until the edits land or the producer
              leaves, and the status is in the words, not the border colour. */}
          {failedWrites.size > 0 && (
            <div
              role="status"
              className="absolute bottom-4 left-4 z-[110] max-w-sm border border-rose-500/30 bg-black px-4 py-3.5"
            >
              <p className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-300">
                Not Saved
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-white/90">
                {failedWrites.size === 1
                  ? "One board edit could not be saved."
                  : `${failedWrites.size} board edits could not be saved.`}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                The change is on your screen but not on the server. Reloading this board will lose it.
              </p>
              <button
                type="button"
                onClick={() => void retryFailedWrites()}
                disabled={retryingWrites}
                className="mt-3 border px-3 py-1.5 text-xs transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
              >
                {retryingWrites ? "Saving edits" : "Save edits again"}
              </button>
            </div>
          )}
        </div>
      </div>
      {contextMenu && (
        <BoardContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          elementId={contextMenu.elementId}
          onEdit={() => { if (contextMenu.elementId) setEditingElementId(contextMenu.elementId); }}
          onDuplicate={() => { if (contextMenu.elementId) duplicateElements([contextMenu.elementId]); }}
          onColorChange={(color) => { if (contextMenu.elementId) updateElement(contextMenu.elementId, { color }); }}
          onBringToFront={() => { if (contextMenu.elementId) { const maxZ = Math.max(...elements.map((e) => e.zIndex), 0); updateElement(contextMenu.elementId, { zIndex: maxZ + 1 }); } }}
          onSendToBack={() => { if (contextMenu.elementId) { const minZ = Math.min(...elements.map((e) => e.zIndex), 0); updateElement(contextMenu.elementId, { zIndex: minZ - 1 }); } }}
          onDelete={() => { if (contextMenu.elementId) deleteElements([contextMenu.elementId]); }}
          onCreateElement={createElement}
          onPaste={handlePaste}
          hasClipboard={clipboard.length > 0}
          currentColor={contextMenu.elementId ? elements.find((e) => e.id === contextMenu.elementId)?.color ?? null : null}
          canvasX={0}
          canvasY={0}
          onClose={() => setContextMenu(null)}
        />
      )}
      {searchOpen && (
        <BoardSearch
          projectId={projectId}
          onNavigateToElement={(boardId, elementId) => {
            if (boardId !== currentBoardId) navigateToBoard(boardId);
            setSelectedIds([elementId]);
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {(() => {
        const lightboxImages = elements
          .filter((el) => el.type === "image" && el.fileUrl)
          .map((el) => ({ id: el.id, url: el.fileUrl!, title: el.title, fileName: el.fileName }));
        const lightboxIndex = lightboxImages.findIndex((img) => img.id === lightboxImageId);
        return lightboxImageId && lightboxIndex >= 0 ? (
          <Lightbox
            images={lightboxImages}
            currentIndex={lightboxIndex}
            onClose={() => setLightboxImageId(null)}
            onNavigate={(index) => setLightboxImageId(lightboxImages[index]?.id ?? null)}
          />
        ) : null;
      })()}
    </div>
  );
}
