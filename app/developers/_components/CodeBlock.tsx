"use client";

import { useRef, useState } from "react";
import { copyText, selectElementText } from "@/lib/clipboard";
import styles from "../developers.module.css";

/** A labeled code sample with a copy button. The text is also selectable by hand. */
export function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const preRef = useRef<HTMLPreElement>(null);

  async function copy() {
    if (await copyText(code)) {
      setCopied("yes");
    } else {
      // Clipboard blocked: select the text so Cmd+C or Ctrl+C still works.
      selectElementText(preRef.current);
      setCopied("no");
    }
    window.setTimeout(() => setCopied(null), 2000);
  }

  const action = copied === "yes" ? "Copied" : copied === "no" ? "Selected" : "Copy";

  return (
    <figure className={styles.code}>
      <figcaption className={styles.codeLabel}>
        <span>{label}</span>
        <button type="button" className={styles.copy} onClick={copy} aria-label={`${action} ${label}`} aria-live="polite">
          {action}
        </button>
      </figcaption>
      <pre ref={preRef} className={styles.pre}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}
