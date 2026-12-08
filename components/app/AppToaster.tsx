"use client";

import { Toaster } from "sonner";
// Ships sonner's rules in the Next CSS chunk, served from 'self'. Without this
// the only copy of them is the bare <style> element sonner appends to <head> at
// import time, which carries no nonce and is therefore blocked by the
// workspace's nonce-only style-src-elem, so every toast would render unstyled at
// position: static, below the fold. proxy.ts also allowlists that element's
// hash so the injection stops logging a violation, but this import is the fix.
import "sonner/dist/styles.css";

/**
 * The one mounted <Toaster />.
 *
 * Eight surfaces already imported `toast` from sonner and called it on save,
 * share, delete and error. None of them did anything: sonner's toast() queues
 * into a store that only renders where a <Toaster /> is mounted, and this
 * codebase mounted none. Every one of those calls was a silent no-op, so a
 * producer clicking Save on an estimate got no confirmation and, worse, no
 * error message when it failed.
 *
 * Mounted in AppShell rather than the root layout on purpose. Every caller
 * lives under app/app/*, and the public marketing and token-gated pages should
 * not ship the toast runtime for a feature they do not use.
 * tests/platform/toaster-mounted.test.ts holds that boundary: it fails if a
 * file outside this shell's tree starts calling toast(), which is exactly how
 * the silent no-op would come back.
 *
 * Styled to the dark chassis, not the paper surfaces. Sonner renders through a
 * portal at the document root, outside the .admin-paper subtree, so it never
 * inherits the cream overrides in app/globals.css and has to state its own
 * colors. These are the chassis tokens from the @theme block.
 */
export function AppToaster() {
  return (
    <Toaster
      position="bottom-right"
      // The default (rich colors, filled backgrounds) reads as a third-party
      // widget dropped on the page. These match the cards the shell already
      // draws, so a toast looks like the same system talking.
      toastOptions={{
        style: {
          background: "#0f0f0f",
          border: "1px solid #303030",
          borderRadius: "2px",
          color: "#e0e0e0",
          fontFamily: "var(--font-inter), system-ui, sans-serif",
          fontSize: "0.8125rem",
        },
        classNames: {
          error: "app-toast-error",
          success: "app-toast-success",
        },
      }}
      // Long enough to read a sentence, short enough not to sit over the work.
      duration={5000}
    />
  );
}
