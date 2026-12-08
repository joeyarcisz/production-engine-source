/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useCallback } from "react";
import { CANVAS, CARD, COLUMN, PANEL, TEXT } from "./card-styles";

interface LightboxProps {
  images: Array<{
    id: string;
    url: string;
    title?: string | null;
    fileName?: string | null;
  }>;
  currentIndex: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
}

export default function Lightbox({
  images,
  currentIndex,
  onClose,
  onNavigate,
}: LightboxProps) {
  const current = images[currentIndex];
  const hasMultiple = images.length > 1;

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) onNavigate(currentIndex - 1);
  }, [currentIndex, onNavigate]);

  const handleNext = useCallback(() => {
    if (currentIndex < images.length - 1) onNavigate(currentIndex + 1);
  }, [currentIndex, images.length, onNavigate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose, handlePrev, handleNext]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{
        zIndex: 200,
        // Opaque ground: the table cleared for one print. A translucent wash
        // would let the dark sidebar through under the caption.
        background: CANVAS.bg,
        animation: "lightbox-fade-in 200ms ease-out",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @keyframes lightbox-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>

      {/* Close button */}
      <button
        onClick={onClose}
        aria-label="Close image viewer"
        className="absolute top-4 right-4 flex items-center justify-center rounded-full cursor-pointer"
        style={{
          width: 40,
          height: 40,
          background: PANEL.bg,
          border: `1px solid ${PANEL.border}`,
          boxShadow: CARD.shadow,
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLElement).style.background = COLUMN.bg;
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLElement).style.background = PANEL.bg;
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke={TEXT.secondary}
          strokeWidth="2"
          strokeLinecap="round"
        >
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      {/* Left arrow */}
      {hasMultiple && currentIndex > 0 && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handlePrev();
          }}
          aria-label="Previous image"
          className="absolute left-4 flex items-center justify-center rounded-full cursor-pointer"
          style={{
            width: 48,
            height: 48,
            background: PANEL.bg,
            border: `1px solid ${PANEL.border}`,
            boxShadow: CARD.shadow,
            top: "50%",
            transform: "translateY(-50%)",
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.background = COLUMN.bg;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.background = PANEL.bg;
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke={TEXT.secondary}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      )}

      {/* Right arrow */}
      {hasMultiple && currentIndex < images.length - 1 && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleNext();
          }}
          aria-label="Next image"
          className="absolute right-4 flex items-center justify-center rounded-full cursor-pointer"
          style={{
            width: 48,
            height: 48,
            background: PANEL.bg,
            border: `1px solid ${PANEL.border}`,
            boxShadow: CARD.shadow,
            top: "50%",
            transform: "translateY(-50%)",
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.background = COLUMN.bg;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.background = PANEL.bg;
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke={TEXT.secondary}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      )}

      {/* Image */}
      <img
        src={current.url}
        alt={current.title || current.fileName || "Image"}
        style={{
          maxWidth: "90vw",
          maxHeight: "85vh",
          objectFit: "contain",
          // A print on a mat: stock border, paper shadow.
          padding: 12,
          background: CARD.bg,
          border: `1px solid ${CARD.border}`,
          borderRadius: 4,
          boxShadow: "0 1px 0 rgba(34,29,24,0.06), 0 30px 60px -30px rgba(34,29,24,0.55)",
        }}
        onClick={(e) => e.stopPropagation()}
        draggable={false}
      />

      {/* Bottom bar */}
      <div
        className="absolute bottom-0 left-0 right-0 flex items-center justify-between px-6 py-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-[12px]" style={{ color: TEXT.secondary }}>
          {current.fileName || current.title || "Image"}
        </div>
        {hasMultiple && (
          <div className="text-[13px]" style={{ color: TEXT.muted }}>
            {currentIndex + 1} of {images.length}
          </div>
        )}
      </div>
    </div>
  );
}
