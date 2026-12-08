"use client";

/**
 * Opens the browser's print dialog, where "Save as PDF" also lives. Screen
 * only: the bar it sits in is print:hidden, so it never lands on the paper.
 */
export default function PrintNowButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="border border-white/60 px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-white transition-colors hover:bg-white hover:text-black"
    >
      Print or save as PDF
    </button>
  );
}
