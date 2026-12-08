/**
 * Put text on the clipboard, and say honestly whether it landed.
 *
 * `navigator.clipboard.writeText` is the modern path, but it is not always
 * there and not always allowed: Safari rejects it outside a fresh user
 * gesture, embedded webviews and some in-app browsers reject it outright, and
 * it does not exist at all on an insecure origin. On 2026-09-29 the Copy
 * button on the one-time API token (components/system/ApiTokensCard.tsx)
 * failed this way, and a token that is shown once cannot be shown again.
 *
 * So this tries the async API first and falls back to the older
 * select-a-hidden-textarea-and-execCommand("copy") route, which those
 * browsers still honour inside the same click. It returns false only when
 * both routes failed, and it never throws, so a caller can branch on the
 * result instead of guessing from a caught error.
 */
export async function copyText(value: string): Promise<boolean> {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(value);
      return true;
    } catch {
      // Rejected (permissions, webview, no user activation). Fall through to
      // the legacy route while the click's activation is still live.
    }
  }
  return copyWithTextarea(value);
}

/**
 * The legacy route: an off-screen textarea, selected, then execCommand. It
 * restores focus and any selection the person had, so a failed or successful
 * copy leaves the page as it found it.
 */
function copyWithTextarea(value: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  // Off screen rather than display:none, which cannot be selected. 16px stops
  // iOS Safari from zooming the page when the field takes focus.
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";

  const previousFocus = document.activeElement as HTMLElement | null;
  const selection = typeof window === "undefined" ? null : window.getSelection();
  const previousRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  document.body.appendChild(textarea);
  let copied = false;
  try {
    textarea.focus();
    textarea.select();
    // iOS ignores select() on a readonly field; setSelectionRange does not.
    textarea.setSelectionRange(0, value.length);
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
    if (selection && previousRange) {
      selection.removeAllRanges();
      selection.addRange(previousRange);
    }
    previousFocus?.focus?.();
  }
  return copied;
}

/**
 * Select every character inside an element, so one Cmd+C (or Ctrl+C) copies
 * it. For the case where copyText returned false and the person has to copy
 * by hand: this does the fiddly part of that for them.
 */
export function selectElementText(element: Element | null): boolean {
  if (!element || typeof window === "undefined") return false;
  const selection = window.getSelection();
  if (!selection) return false;
  selection.removeAllRanges();
  selection.selectAllChildren(element);
  return selection.toString().length > 0;
}
