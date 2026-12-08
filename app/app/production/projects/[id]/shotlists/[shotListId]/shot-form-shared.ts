/**
 * Shared form pieces for the routed shot surfaces under a shot list.
 *
 * These lived inside ShotListDetailClient while the add, edit and import forms
 * were overlays on that page. Phase M2 moved those forms onto real routes
 * (shots/new, shots/[shotId], import), so the helpers they share now live here
 * instead of being re-declared per file.
 */

/** Auto-increment a shot number: 1 -> 2, 1A -> 1B, 1Z -> 2A. */
export function getNextShotNumber(lastNumber: string): string {
  if (!lastNumber) return "1";

  // Match an optional numeric prefix and an optional letter suffix
  const match = lastNumber.match(/^(\d+)([A-Za-z]?)$/);
  if (!match) {
    // Unrecognised format: just return the last number unchanged so user can fix it
    return lastNumber;
  }

  const num = parseInt(match[1], 10);
  const letter = match[2].toUpperCase();

  if (!letter) {
    // Pure number: 1 -> 2, 10 -> 11
    return String(num + 1);
  }

  if (letter === "Z") {
    // Wrap: 1Z -> 2A
    return String(num + 1) + "A";
  }

  // Increment letter: 1A -> 1B, 2C -> 2D
  return String(num) + String.fromCharCode(letter.charCodeAt(0) + 1);
}

/** Empty shot form state. */
export function emptyShot() {
  return {
    shotNumber: "",
    size: "",
    movement: "",
    angle: "",
    lens: "",
    frameRate: "",
    equipment: "",
    lighting: "",
    description: "",
    notes: "",
  };
}

export const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
export const labelClasses =
  "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
export const selectClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";
