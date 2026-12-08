"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TreatmentDeck } from "@/components/admin/production/treatment/TreatmentDeck";
import type { TreatmentWithSlides } from "./TreatmentBuilderClient";
import styles from "./TreatmentWorkspace.module.css";

interface Props {
  treatment: TreatmentWithSlides;
  cornerLogoUrl?: string | null;
}

export function TreatmentPrintPages({ treatment, cornerLogoUrl }: Props) {
  return (
    <TreatmentDeck treatment={treatment} slides={treatment.slides} cornerLogoUrl={cornerLogoUrl} />
  );
}

/** Mount only while the producer is reviewing this saved version. */
export default function TreatmentPrint({ treatment, cornerLogoUrl }: Props) {
  const [mounted, setMounted] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pages = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A body portal must wait for hydration; the server has no document body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  const print = async () => {
    setPrinting(true);
    setError(null);
    try {
      await document.fonts.ready;
      const images = Array.from(pages.current?.querySelectorAll("img") ?? []);
      await Promise.all(images.map(async (image) => {
        await image.decode();
        if (!image.naturalWidth) throw new Error("Image unavailable");
      }));
      window.print();
    } catch {
      setError("An image could not load for printing. Check the page images and try again.");
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className={styles.printAction}>
      <button type="button" className={styles.primary} onClick={() => void print()} disabled={!mounted || printing}>
        {printing ? "Preparing pages…" : "Print / save PDF"}
      </button>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {mounted ? createPortal(
        <div ref={pages} className={styles.printRoot}>
          <TreatmentPrintPages treatment={treatment} cornerLogoUrl={cornerLogoUrl} />
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
