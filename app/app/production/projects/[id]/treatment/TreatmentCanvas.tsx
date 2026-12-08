"use client";

import { useEffect, useRef, useState } from "react";
import { TreatmentDeck } from "@/components/admin/production/treatment/TreatmentDeck";
import type { TreatmentWithSlides } from "./TreatmentBuilderClient";
import styles from "./TreatmentWorkspace.module.css";

interface Props {
  treatment: TreatmentWithSlides;
  slotKey: string;
  cornerLogoUrl?: string | null;
}

/** Scale the composition, not its type or column layout, to the editor width. */
export default function TreatmentCanvas({ treatment, slotKey, cornerLogoUrl }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pageText, setPageText] = useState("");
  const slide = treatment.slides.find((page) => page.slotKey === slotKey);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setScale(entry.contentRect.width / 1280);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={container} className={styles.canvasFrame} style={{ height: 720 * scale }}>
      <div className={styles.canvas} style={{ width: 1280, height: 720, transform: `scale(${scale})` }}>
        <TreatmentDeck
          treatment={treatment}
          slides={treatment.slides}
          visibleSlotKey={slotKey}
          cornerLogoUrl={cornerLogoUrl}
        />
      </div>
      </div>
      <details key={`${treatment.id}:${slotKey}:${slide?.updatedAt}`} className={styles.pageReading} onToggle={(event) => {
        if (event.currentTarget.open) setPageText(container.current?.innerText ?? "");
      }}>
        <summary>Read page text</summary>
        <div>{pageText || "This page has no text yet."}</div>
      </details>
    </>
  );
}
