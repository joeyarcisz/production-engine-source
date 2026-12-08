"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor client component is kept VERBATIM;
   PE's stricter compiler rules flag the donor patterns. Revisit per-component
   when the clone stabilizes. */

import { useCallback, useEffect, useRef, useState } from "react";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import type { BoardElementType } from "./shared/board-types";
import { CANVAS, PANEL, TEXT } from "./shared/card-styles";

interface SearchResultElement {
  id: string;
  type: BoardElementType;
  title: string | null;
  content: string | null;
  board: {
    id: string;
    title: string;
    parentId: string | null;
  };
}

interface BoardSearchProps {
  projectId: string;
  onNavigateToElement: (boardId: string, elementId: string) => void;
  onClose: () => void;
}

const TYPE_COLORS: Record<BoardElementType, string> = {
  note: "#2e5b96",
  image: "#385f49",
  link: "#5b3f7e",
  board: "#1f5f5a",
  column: "#8a6228",
  comment: "#8a2f62",
  file: "#7e2f2f",
  line: CANVAS.line,
};

export default function BoardSearch({
  projectId,
  onNavigateToElement,
  onClose,
}: BoardSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultElement[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Escape key closes the overlay
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  /**
   * Not best-effort, whatever the old comment said.
   *
   * A failed search left `results` alone and dropped straight into the "No
   * results" branch, which is the same thing the overlay shows when the board
   * genuinely does not contain the phrase. The producer's next move differs
   * completely between those two: retry the search, or go rebuild a note they
   * think was never made. That is the definition of a failure worth speaking.
   */
  const runSearch = useCallback(
    async (term: string) => {
      setIsLoading(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/boards/search?q=${encodeURIComponent(term)}`
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "Search results could not be loaded."),
          );
        }
        setResults(await res.json());
      } catch (error) {
        setResults([]);
        setSearchError(loadFailureMessage(error, "search results"));
      } finally {
        setIsLoading(false);
      }
    },
    [projectId],
  );

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    if (!query.trim()) {
      setResults([]);
      setSearchError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    debounceRef.current = setTimeout(() => {
      void runSearch(query.trim());
    }, 300);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [query, runSearch]);

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 backdrop-blur-sm z-[150] flex items-start justify-center pt-[20vh]"
      style={{ background: "rgba(233,228,217,0.88)" }}
      onClick={onClose}
    >
      {/* Container */}
      <div
        className="max-w-lg w-full max-h-[60vh] overflow-hidden"
        style={{
          background: PANEL.bg,
          border: `1px solid ${PANEL.border}`,
          borderRadius: 16,
          boxShadow: PANEL.shadow,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Input */}
        <input aria-label="Search boards..."
          autoFocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search boards..."
          className="w-full text-[15px] p-5 outline-none placeholder:text-[#6b6156]"
          style={{
            background: "transparent",
            color: TEXT.primary,
            border: "none",
            borderBottom: `1px solid ${PANEL.border}`,
          }}
        />

        {/* Results */}
        <div className="overflow-y-auto max-h-[calc(60vh-64px)]">
          {isLoading ? (
            <div className="text-center text-[12px] py-8" style={{ color: TEXT.muted }}>
              Searching...
            </div>
          ) : searchError ? (
            <LoadFailureNotice
              compact
              what="search results"
              detail={searchError}
              onRetry={() => void runSearch(query.trim())}
              className="px-5 py-6"
            />
          ) : query.trim() && results.length === 0 ? (
            <div className="text-center text-[12px] py-8" style={{ color: TEXT.muted }}>
              No results
            </div>
          ) : (
            results.map((result) => (
              <button
                key={result.id}
                className="flex items-center gap-3 p-3 px-5 cursor-pointer w-full text-left transition-colors"
                style={{ background: "transparent", border: "none" }}
                onClick={() => {
                  onNavigateToElement(result.board.id, result.id);
                  onClose();
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = PANEL.hover;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "transparent";
                }}
              >
                {/* Type indicator dot */}
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: TYPE_COLORS[result.type] }}
                />

                {/* Title */}
                <span className="text-[12px] font-medium truncate flex-1" style={{ color: TEXT.primary }}>
                  {result.title ?? result.content ?? result.type}
                </span>

                {/* Board path */}
                <span className="text-[10px] ml-auto flex-shrink-0" style={{ color: TEXT.muted }}>
                  {result.board.title}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
