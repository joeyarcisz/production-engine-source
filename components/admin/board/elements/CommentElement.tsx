"use client";

import { useCallback, useRef, useEffect, useState } from "react";
import DOMPurify from "dompurify";
import type { BoardElementData } from "../shared/board-types";
import { CARD, COMMENT } from "../shared/card-styles";

interface CommentElementProps {
  element: BoardElementData;
  isEditing: boolean;
  onUpdateElement: (id: string, updates: Partial<BoardElementData>) => void;
}

export default function CommentElement({
  element,
  isEditing,
  onUpdateElement,
}: CommentElementProps) {
  const editableRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    if (isEditing && editableRef.current) {
      editableRef.current.focus();
      // Place cursor at end
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(editableRef.current);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }, [isEditing]);

  const handleBlur = useCallback(() => {
    if (editableRef.current) {
      onUpdateElement(element.id, {
        content: editableRef.current.textContent ?? "",
      });
    }
  }, [element.id, onUpdateElement]);

  const handleInput = useCallback(() => {
    if (editableRef.current) {
      onUpdateElement(element.id, {
        content: editableRef.current.textContent ?? "",
      });
    }
  }, [element.id, onUpdateElement]);

  // Sanitize content with DOMPurify to prevent XSS
  const sanitizedContent = DOMPurify.sanitize(element.content || "");

  return (
    <div
      className="relative"
      style={{ width: 200 }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Speech bubble pointer */}
      <div
        style={{
          position: "absolute",
          top: -7,
          left: 16,
          width: 14,
          height: 14,
          background: COMMENT.pointerBg,
          borderLeft: `1px solid ${COMMENT.border}`,
          borderTop: `1px solid ${COMMENT.border}`,
          transform: "rotate(45deg)",
          zIndex: 1,
        }}
      />

      {/* Comment body */}
      <div
        style={{
          background: COMMENT.bg,
          border: `1px solid ${isHovered ? COMMENT.borderHover : COMMENT.border}`,
          borderRadius: 10,
          padding: "14px 16px",
          boxShadow: CARD.shadow,
          transition: "all 150ms ease",
          position: "relative",
        }}
      >
        {isEditing ? (
          <div
            ref={editableRef}
            contentEditable
            suppressContentEditableWarning
            onBlur={handleBlur}
            onInput={handleInput}
            style={{
              color: COMMENT.text,
              fontSize: 13,
              lineHeight: 1.6,
              outline: "none",
              minHeight: "1.5em",
            }}
          >
            {element.content ?? ""}
          </div>
        ) : (
          <div
            style={{
              color: COMMENT.text,
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            {sanitizedContent || ""}
          </div>
        )}
      </div>
    </div>
  );
}
