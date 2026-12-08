/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useState } from "react";
import {
  isLocalResourceHref,
  openLocalResourceWithFallback,
} from "@/components/admin/LocalResourceLink";
import type { BoardElementData } from "../shared/board-types";
import CardBase from "../shared/CardBase";
import { CARD, OVERLAY, SELECTION, TEXT } from "../shared/card-styles";

interface LinkElementProps {
  element: BoardElementData;
  isEditing: boolean;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
}

function extractDomain(url: string | null): string {
  if (!url) return "";
  if (isLocalResourceHref(url)) return "local file";
  try {
    return new URL(url).hostname.replace("www.", "");
  } catch {
    return url;
  }
}

function LinkIcon() {
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 24 24"
      fill="none"
      stroke={SELECTION.color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ opacity: 0.4 }}
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke={OVERLAY.ink}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

export default function LinkElement({
  element,
  isEditing,
  onUpdateElement,
}: LinkElementProps) {
  const domain = extractDomain(element.url);
  const [isHovered, setIsHovered] = useState(false);

  const handleClick = useCallback(() => {
    if (isEditing || !element.url) return;
    if (isLocalResourceHref(element.url)) {
      void openLocalResourceWithFallback(element.url);
      return;
    }
    window.open(element.url, "_blank");
  }, [element.url, isEditing]);

  const handleUrlChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onUpdateElement(element.id, { url: e.target.value });
    },
    [element.id, onUpdateElement]
  );

  return (
    <CardBase
      className="group"
      onClick={handleClick}
      style={{
        cursor: isEditing ? "default" : "pointer",
        overflow: "hidden",
      }}
    >
      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Preview area */}
        <div className="relative" style={{ height: 130, overflow: "hidden" }}>
          {element.fileUrl ? (
            <img
              src={element.fileUrl}
              alt={element.title || "Link preview"}
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center"
              style={{
                background: "linear-gradient(135deg, #e8ecef, #dfe5ea)",
              }}
            >
              <LinkIcon />
            </div>
          )}

          {/* External link icon: appears on hover at top-right */}
          {!isEditing && (
            <div
              className="absolute top-2 right-2 rounded-md transition-opacity duration-150"
              style={{
                backgroundColor: OVERLAY.bg,
                padding: 6,
                opacity: isHovered ? 1 : 0,
              }}
            >
              <ExternalLinkIcon />
            </div>
          )}
        </div>

        {/* Info section */}
        <div style={{ padding: "14px 16px" }}>
          {isEditing ? (
            <input aria-label="https://..."
              type="text"
              value={element.url ?? ""}
              onChange={handleUrlChange}
              placeholder="https://..."
              className="text-[13px] w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 placeholder:text-[#6b6156]"
              style={{
                backgroundColor: "transparent",
                border: "none",
                borderBottom: `1px solid ${CARD.borderHover}`,
                color: TEXT.primary,
                paddingBottom: 4,
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderBottomColor = SELECTION.color;
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderBottomColor = CARD.borderHover;
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <>
              {/* Domain row */}
              <div className="flex items-center gap-1.5 mb-1">
                <div
                  className="flex-shrink-0 rounded-full"
                  style={{
                    width: 8,
                    height: 8,
                    backgroundColor: SELECTION.color,
                  }}
                />
                <span className="text-[11px] truncate" style={{ color: TEXT.muted }}>
                  {domain}
                </span>
              </div>

              {/* Title */}
              <p
                className="text-[13px] font-medium"
                style={{
                  color: TEXT.primary,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {element.title || domain || "Untitled link"}
              </p>
            </>
          )}
        </div>
      </div>
    </CardBase>
  );
}
