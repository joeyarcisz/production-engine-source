"use client";

import { useCallback } from "react";
import {
  isLocalResourceHref,
  openLocalResourceWithFallback,
} from "@/components/admin/LocalResourceLink";
import { formatAdminDate } from "@/lib/dates";
import type { BoardElementData } from "../shared/board-types";
import { TEXT, getFileTypeColor, getFileTypeLabel } from "../shared/card-styles";
import { formatFileSize } from "../shared/board-utils";
import CardBase from "../shared/CardBase";

interface FileElementProps {
  element: BoardElementData;
}

export default function FileElement({ element }: FileElementProps) {
  const fileName = element.fileName || "Untitled file";
  const typeColor = getFileTypeColor(fileName);
  const typeLabel = getFileTypeLabel(fileName);
  const sizeStr = formatFileSize(element.fileSize);
  const dateStr = formatAdminDate(element.createdAt);

  const handleClick = useCallback(() => {
    if (!element.fileUrl) return;
    if (isLocalResourceHref(element.fileUrl)) {
      void openLocalResourceWithFallback(element.fileUrl);
      return;
    }
    window.open(element.fileUrl, "_blank");
  }, [element.fileUrl]);

  return (
    <CardBase
      className="group cursor-pointer"
      onClick={handleClick}
    >
      <div className="flex items-center gap-3 p-4">
        {/* File type icon box */}
        <div
          className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ backgroundColor: `${typeColor}26` }}
        >
          <span
            className="font-[family-name:var(--font-heading)] text-[11px] font-bold"
            style={{ color: typeColor }}
          >
            {typeLabel}
          </span>
        </div>

        {/* File info */}
        <div className="min-w-0 flex-1">
          <h4
            className="text-[13px] font-medium truncate"
            style={{
              color: TEXT.primary,
              maxWidth: 140,
              textOverflow: "ellipsis",
              overflow: "hidden",
              whiteSpace: "nowrap",
            }}
          >
            {fileName}
          </h4>
          <p className="text-[11px] mt-0.5" style={{ color: TEXT.muted }}>
            {[sizeStr, dateStr].filter(Boolean).join(" \u00B7 ")}
          </p>
        </div>

        {/* Download arrow: fades in on hover */}
        <div className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke={TEXT.secondary}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
        </div>
      </div>
    </CardBase>
  );
}
