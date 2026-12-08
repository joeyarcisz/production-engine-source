/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useRef, useEffect } from "react";
import type { BoardElementData } from "../shared/board-types";
import CardBase from "../shared/CardBase";
import { OVERLAY, TEXT } from "../shared/card-styles";

interface ImageElementProps {
  element: BoardElementData;
  isEditing: boolean;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
  uploadProgress?: number;
}

export default function ImageElement({
  element,
  isEditing,
  onUpdateElement,
  uploadProgress,
}: ImageElementProps) {
  const captionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isEditing && captionRef.current) {
      captionRef.current.focus();
    }
  }, [isEditing]);

  const handleCaptionBlur = useCallback(() => {
    if (captionRef.current) {
      onUpdateElement(element.id, {
        title: captionRef.current.textContent ?? "",
      });
    }
  }, [element.id, onUpdateElement]);

  const hasCaption = element.title && element.title.trim() !== "";

  return (
    <CardBase
      style={{ width: element.width ?? 280 }}
    >
      {/* Image area */}
      {element.fileUrl ? (
        <div className="group relative overflow-hidden">
          <img
            src={element.fileUrl}
            alt={element.title || ""}
            className="w-full h-auto block transition-transform duration-300 ease-in-out"
            style={{ objectFit: "cover" }}
            draggable={false}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLImageElement).style.transform = "scale(1.02)";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLImageElement).style.transform = "scale(1)";
            }}
          />
          {/* EXPAND badge on hover */}
          <span className="absolute bottom-2 right-2 rounded-md px-2 py-1 text-[9px] tracking-widest uppercase pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-200"
            style={{ background: OVERLAY.bg, color: OVERLAY.ink }}
          >
            Expand
          </span>
        </div>
      ) : (
        <div
          className="relative flex items-center justify-center overflow-hidden"
          style={{ height: 160, background: "#efe8dc" }}
        >
          {/* Shimmer animation. The animation lives in the class, not inline,
              so the reduced-motion rule below can switch it off; an inline
              animation would need !important to override. */}
          <div
            className="absolute inset-0 board-upload-shimmer"
            style={{
              background: "linear-gradient(90deg, #efe8dc 25%, #f8f3ea 50%, #efe8dc 75%)",
              backgroundSize: "200% 100%",
            }}
          />
          {uploadProgress != null && (
            <span
              className="relative z-10 text-[14px] font-medium"
              style={{ color: TEXT.muted }}
            >
              {Math.round(uploadProgress)}%
            </span>
          )}
          <style>{`
            .board-upload-shimmer {
              animation: shimmer 1.8s ease-in-out infinite;
            }
            @keyframes shimmer {
              0% { background-position: 200% 0; }
              100% { background-position: -200% 0; }
            }
            /* Travelling motion, looping for as long as the upload runs. The
               percentage readout beside it already says the upload is alive,
               so a reader who asked for reduced motion loses no information. */
            @media (prefers-reduced-motion: reduce) {
              .board-upload-shimmer {
                animation: none;
              }
            }
          `}</style>
        </div>
      )}

      {/* Caption */}
      {isEditing ? (
        <div className="px-4 py-3">
          <div
            ref={captionRef}
            contentEditable
            suppressContentEditableWarning
            onBlur={handleCaptionBlur}
            className="text-[11px] focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 min-h-[1em]"
            style={{ color: TEXT.muted }}
          >
            {element.title ?? ""}
          </div>
        </div>
      ) : hasCaption ? (
        <div className="px-4 py-3">
          <p className="text-[11px]" style={{ color: TEXT.muted }}>
            {element.title}
          </p>
        </div>
      ) : null}
    </CardBase>
  );
}
