/**
 * Brings a form field that just failed validation onto the screen.
 *
 * Long workspace forms fold into `<details>` sections so a producer sees one
 * screen instead of three. A field inside a closed section cannot be focused
 * and cannot be read, so a form that rejects one has nothing to point at: the
 * producer presses Save, the page does not move, and the button looks dead.
 *
 * Browser-DOM only. Import it from client components.
 */

/** Opens every collapsed `<details>` between `control` and the document. */
export function openEnclosingSections(control: Element): void {
  for (
    let node: HTMLElement | null = control.parentElement;
    node;
    node = node.parentElement
  ) {
    if (node instanceof HTMLDetailsElement && !node.open) {
      node.open = true;
    }
  }
}

/**
 * Opens the field's collapsed ancestors, scrolls it into view and focuses it.
 *
 * For a form that validates in JavaScript rather than through the browser's
 * own constraint validation. Native validation already scrolls and focuses
 * once RevealInvalidField has opened the section, so that path only needs
 * openEnclosingSections.
 */
export function revealField(control: HTMLElement | null): void {
  if (!control) return;
  openEnclosingSections(control);
  // `block: "center"` rather than the default: a sticky action bar sits over
  // the bottom of these forms, and "nearest" parks the field underneath it.
  // The glide is skipped for anyone who asked for less motion; they still get
  // taken to the field, just without the travel.
  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  control.scrollIntoView({
    block: "center",
    behavior: reducedMotion ? "auto" : "smooth",
  });
  control.focus({ preventScroll: true });
}
