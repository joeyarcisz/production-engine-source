"use client";

import { useEffect } from "react";

import { openEnclosingSections } from "@/lib/reveal-field";

/**
 * Opens any collapsed section that is hiding the field which just blocked a
 * submit.
 *
 * Long workspace forms fold into `<details>` sections so a producer sees one
 * screen instead of ten. That trade has one sharp edge: a `required` control
 * inside a CLOSED `<details>` cannot be focused, so the browser refuses the
 * submit, has nowhere to put its "Please fill out this field" bubble, and
 * shows nothing at all. The producer presses Save, the page does not move,
 * and there is no way to find out why. It is the worst failure a form can
 * have, because it looks like the button is dead.
 *
 * Every fold shipped so far avoids it by keeping any section that holds a
 * required control open. That works, but it means the sections a form most
 * wants to fold are the ones it may not, and it relies on whoever adds the
 * next `required` attribute remembering the rule.
 *
 * This removes the edge instead of routing around it. The browser's
 * interactive validation fires `invalid` at every failing control FIRST, and
 * only afterwards focuses the first one and reports the problem. So opening
 * the ancestors here, synchronously, happens before the focus attempt: by the
 * time the browser looks for somewhere to point, the field is on screen and
 * the native message lands on it.
 *
 * `invalid` does not bubble, which is why this listens in the CAPTURE phase.
 * Capture runs from the document down to the target for every event, bubbling
 * or not, so one listener on the document sees every control in the shell.
 * That is also why this is mounted once in the workspace layout rather than
 * wired into each form: 191 pages inherit it by existing, and a form written
 * next month inherits it without knowing it is there.
 */
export function RevealInvalidField() {
  useEffect(() => {
    function reveal(event: Event) {
      const control = event.target;
      if (!(control instanceof HTMLElement)) return;

      // Opening the ancestors is all this needs to do. The browser focuses
      // and scrolls to the first failing control itself, once it is
      // focusable.
      openEnclosingSections(control);
    }

    document.addEventListener("invalid", reveal, true);
    return () => document.removeEventListener("invalid", reveal, true);
  }, []);

  return null;
}
