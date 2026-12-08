"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { useEffect, useRef } from "react";
import { PANEL, SELECTION, TEXT } from "./card-styles";

interface RichTextEditorProps {
  content: string;
  onUpdate: (content: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

function BoldIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
      <path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
    </svg>
  );
}

function ItalicIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="4" x2="10" y2="4" />
      <line x1="14" y1="20" x2="5" y2="20" />
      <line x1="15" y1="4" x2="9" y2="20" />
    </svg>
  );
}

function StrikeIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <path d="M16 6C16 6 14.5 4 12 4C9.5 4 7 5.5 7 8C7 10.5 9.5 11 12 12C14.5 13 17 13.5 17 16C17 18.5 14.5 20 12 20C9.5 20 8 18 8 18" />
    </svg>
  );
}

function HeadingIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="9" y1="20" x2="15" y2="20" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  );
}

function BulletIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <circle cx="3" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="18" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function OrderedListIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="10" y1="6" x2="21" y2="6" />
      <line x1="10" y1="12" x2="21" y2="12" />
      <line x1="10" y1="18" x2="21" y2="18" />
      <path d="M4 6h1v4" />
      <path d="M4 10h2" />
      <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

const btnBase =
  "w-7 h-7 flex items-center justify-center rounded-md text-xs transition-colors";

// Inline, not utility classes: on the paper board the unlayered
// `.admin-paper button` rule repaints every button and would erase the active
// state. aria-pressed carries the state, so hover leaves an active button be.
function btnStyle(active: boolean): React.CSSProperties {
  return active
    ? { background: SELECTION.tint, color: SELECTION.color, border: "none" }
    : { background: "transparent", color: TEXT.muted, border: "none" };
}

function btnHoverOn(e: React.MouseEvent<HTMLButtonElement>) {
  if (e.currentTarget.getAttribute("aria-pressed") === "true") return;
  e.currentTarget.style.background = PANEL.hover;
  e.currentTarget.style.color = TEXT.primary;
}

function btnHoverOff(e: React.MouseEvent<HTMLButtonElement>) {
  if (e.currentTarget.getAttribute("aria-pressed") === "true") return;
  e.currentTarget.style.background = "transparent";
  e.currentTarget.style.color = TEXT.muted;
}

function Separator() {
  return <div className="w-px h-4 mx-0.5 flex-shrink-0" style={{ background: PANEL.border }} />;
}

export default function RichTextEditor({
  content,
  onUpdate,
  placeholder,
  autoFocus,
}: RichTextEditorProps) {
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          // No colour class: it is saved into the note's HTML, and a stored
          // colour outlives the theme. The board colours links in globals.css.
          class: "underline cursor-pointer",
        },
      }),
      Image.configure({
        inline: true,
      }),
      Placeholder.configure({
        placeholder: placeholder ?? "Start typing...",
      }),
    ],
    content,
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 min-h-[40px] text-[#5d5348] text-[12px] leading-[1.6]",
      },
    },
    onUpdate: ({ editor }) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        onUpdate(editor.getHTML());
      }, 300);
    },
  });

  useEffect(() => {
    if (autoFocus && editor) {
      editor.commands.focus("end");
    }
  }, [autoFocus, editor]);

  if (!editor) return null;

  const handleLinkClick = () => {
    const url = window.prompt("URL:");
    if (url) {
      editor.chain().focus().setLink({ href: url }).run();
    }
  };

  return (
    <>
      <BubbleMenu
        editor={editor}
      >
        <div
          className="flex gap-0.5 rounded-lg px-1 py-0.5"
          style={{
            background: PANEL.bg,
            border: `1px solid ${PANEL.border}`,
            boxShadow: PANEL.shadow,
          }}
        >
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={btnBase}
            style={btnStyle(editor.isActive("bold"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Bold"
            aria-label="Bold"
            aria-pressed={editor.isActive("bold")}
          >
            <BoldIcon />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={btnBase}
            style={btnStyle(editor.isActive("italic"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Italic"
            aria-label="Italic"
            aria-pressed={editor.isActive("italic")}
          >
            <ItalicIcon />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={btnBase}
            style={btnStyle(editor.isActive("strike"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Strikethrough"
            aria-label="Strikethrough"
            aria-pressed={editor.isActive("strike")}
          >
            <StrikeIcon />
          </button>
          <Separator />
          <button
            type="button"
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
            className={btnBase}
            style={btnStyle(editor.isActive("heading"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Heading"
            aria-label="Heading"
            aria-pressed={editor.isActive("heading")}
          >
            <HeadingIcon />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={btnBase}
            style={btnStyle(editor.isActive("bulletList"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Bullet List"
            aria-label="Bullet list"
            aria-pressed={editor.isActive("bulletList")}
          >
            <BulletIcon />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={btnBase}
            style={btnStyle(editor.isActive("orderedList"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Ordered List"
            aria-label="Ordered list"
            aria-pressed={editor.isActive("orderedList")}
          >
            <OrderedListIcon />
          </button>
          <Separator />
          <button
            type="button"
            onClick={handleLinkClick}
            className={btnBase}
            style={btnStyle(editor.isActive("link"))}
            onMouseEnter={btnHoverOn}
            onMouseLeave={btnHoverOff}
            title="Link"
            aria-label="Link"
            aria-pressed={editor.isActive("link")}
          >
            <LinkIcon />
          </button>
        </div>
      </BubbleMenu>
      <EditorContent editor={editor} />
    </>
  );
}
