"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import DialogShell from "@/components/admin/DialogShell";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  // When set, renders a text input below the message and disables the
  // confirm button until the trimmed input value equals this string
  // exactly. Used for irreversible actions (e.g. permanent project delete)
  // where typing the resource name proves intent.
  requireTextMatch?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  requireTextMatch,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [matchInput, setMatchInput] = useState("");
  const [wasOpen, setWasOpen] = useState(open);

  // React docs "Adjusting state on a prop change" pattern: clear the
  // text-match input each time the dialog (re-)opens. Compared in render
  // rather than in an effect to comply with react-hooks/set-state-in-effect.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setMatchInput("");
  }

  // Override DialogShell's default initial focus (first focusable, which
  // would be the cancel button) with the confirm button or text-match input.
  useEffect(() => {
    if (!open) return;
    // Wait for DialogShell's initial focus + render, then claim focus.
    const id = window.setTimeout(() => {
      if (requireTextMatch) {
        inputRef.current?.focus();
      } else {
        confirmRef.current?.focus();
      }
    }, 10);
    return () => window.clearTimeout(id);
  }, [open, requireTextMatch]);

  const matchSatisfied =
    !requireTextMatch || matchInput.trim() === requireTextMatch;

  return (
    <DialogShell
      open={open}
      onClose={onCancel}
      title={title}
      closeLabel={`Close ${title} dialog`}
      maxWidthClass="max-w-md"
      zIndexClass="z-[70]"
      hideChrome
    >
      <div className="bg-card border border-card-border rounded-lg shadow-xl w-full mx-4 p-6">
        <h2 className="text-sm uppercase tracking-widest text-white font-[family-name:var(--font-heading)] mb-3">
          {title}
        </h2>
        <p className="text-steel text-sm leading-relaxed mb-6">{message}</p>
        {requireTextMatch && (
          <input
            ref={inputRef}
            type="text"
            value={matchInput}
            onChange={(e) => setMatchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matchSatisfied) onConfirm();
            }}
            placeholder={requireTextMatch}
            aria-label={`Type "${requireTextMatch}" to confirm`}
            className="w-full mb-6 px-3 py-2 bg-black/40 border border-card-border rounded text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-red-800/60"
          />
        )}
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border rounded transition-colors font-[family-name:var(--font-heading)]"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            onClick={onConfirm}
            disabled={!matchSatisfied}
            className={`px-4 py-2 text-[10px] uppercase tracking-widest rounded transition-colors font-[family-name:var(--font-heading)] disabled:opacity-40 disabled:cursor-not-allowed ${
              destructive
                ? "bg-red-900/60 text-red-300 hover:bg-red-900/80 border border-red-800/50 disabled:hover:bg-red-900/60"
                : "bg-steel text-black hover:bg-white disabled:hover:bg-steel"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

// Hook for easy usage: const { confirm, ConfirmDialogEl } = useConfirmDialog();

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export function useConfirmDialog() {
  const [state, setState] = useState<{
    open: boolean;
    options: ConfirmOptions;
    resolve: ((value: boolean) => void) | null;
  }>({
    open: false,
    options: { message: "" },
    resolve: null,
  });

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setState({ open: true, options, resolve });
    });
  }, []);

  const handleConfirm = useCallback(() => {
    state.resolve?.(true);
    setState((s) => ({ ...s, open: false, resolve: null }));
  }, [state]);

  const handleCancel = useCallback(() => {
    state.resolve?.(false);
    setState((s) => ({ ...s, open: false, resolve: null }));
  }, [state]);

  const ConfirmDialogEl = (
    <ConfirmDialog
      open={state.open}
      title={state.options.title || "Confirm"}
      message={state.options.message}
      confirmLabel={state.options.confirmLabel}
      cancelLabel={state.options.cancelLabel}
      destructive={state.options.destructive}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    />
  );

  return { confirm, ConfirmDialogEl };
}
