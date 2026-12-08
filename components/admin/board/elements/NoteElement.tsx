"use client";

import { useCallback } from "react";
import DOMPurify from "dompurify";
import type { BoardElementData } from "../shared/board-types";
import { ACCENT_COLORS, TEXT } from "../shared/card-styles";
import CardBase from "../shared/CardBase";
import RichTextEditor from "../shared/RichTextEditor";

interface NoteElementProps {
  element: BoardElementData;
  isEditing: boolean;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
}

function getGradientForColor(color: string | null): string | null {
  if (!color) return null;
  const match = ACCENT_COLORS.find((ac) => ac.value === color);
  return match ? match.gradient : null;
}

export default function NoteElement({
  element,
  isEditing,
  onUpdateElement,
}: NoteElementProps) {
  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onUpdateElement(element.id, { title: e.target.value });
    },
    [element.id, onUpdateElement]
  );

  const handleContentUpdate = useCallback(
    (content: string) => {
      onUpdateElement(element.id, { content });
    },
    [element.id, onUpdateElement]
  );

  // Sanitize HTML content with DOMPurify to prevent XSS when rendering
  // user-provided rich text content outside of the editor
  const sanitizedContent = DOMPurify.sanitize(element.content || "");
  const hasContent = sanitizedContent && sanitizedContent !== "<p></p>" && sanitizedContent.trim() !== "";
  const colorStripe = getGradientForColor(element.color ?? null);

  return (
    <CardBase
      colorStripe={colorStripe}
      style={{ width: element.width ?? 240 }}
    >
      <div style={{ padding: 16 }}>
        {/* Title */}
        {isEditing ? (
          <input aria-label="Untitled"
            type="text"
            value={element.title ?? ""}
            onChange={handleTitleChange}
            placeholder="Untitled"
            className="font-[family-name:var(--font-heading)] text-[14px] font-semibold bg-transparent border-none focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 w-full placeholder:text-[#6b6156]"
            style={{ color: TEXT.primary, letterSpacing: "0.01em" }}
          />
        ) : (
          <h4
            className="font-[family-name:var(--font-heading)] text-[14px] font-semibold"
            style={{ color: TEXT.primary, letterSpacing: "0.01em" }}
          >
            {element.title || "Untitled"}
          </h4>
        )}

        {/* Body */}
        <div className="mt-2">
          {isEditing ? (
            <div className="text-[12px] leading-[1.6]" style={{ color: TEXT.secondary }}>
              <RichTextEditor
                content={element.content ?? ""}
                onUpdate={handleContentUpdate}
                placeholder="Write something..."
                autoFocus={!element.title}
              />
            </div>
          ) : hasContent ? (
            <div
              dangerouslySetInnerHTML={{ __html: sanitizedContent }}
              className="text-[12px] leading-[1.6] prose prose-sm max-w-none"
              style={{ color: TEXT.secondary }}
            />
          ) : (
            <p className="text-[12px] italic" style={{ color: TEXT.muted }}>
              Click to add a note...
            </p>
          )}
        </div>
      </div>
    </CardBase>
  );
}
