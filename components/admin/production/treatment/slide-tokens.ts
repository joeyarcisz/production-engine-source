/**
 * Treatment slide design tokens.
 *
 * Mirrors the donor deck's visual language (module 3 clone).
 *
 * The source deck uses Druk-Bold (heading) + AeonikFono (body); this clone
 * substitutes the existing tenant font stack: Rajdhani 700 for headings, Inter 400 for body
 * (both already loaded via app/globals.css `@theme inline`). All other tokens
 * (gold accent, dark background, muted whites, gradient overlays, slide aspect
 * ratio) match the source 1:1.
 */

export const TREATMENT_TOKENS = {
  gold: "#d4a843",
  dark: "#1a1a1a",
  light: "#f2f2f2",
  white: "#ffffff",
  muted: "rgba(255,255,255,0.5)",
  mutedDark: "rgba(0,0,0,0.6)",
  mutedDarkSoft: "rgba(0,0,0,0.45)",
  body: "rgba(255,255,255,0.85)",
  bodySoft: "rgba(255,255,255,0.7)",
  colText: "rgba(255,255,255,0.8)",
  testTagline: "rgba(255,255,255,0.55)",
  testDesc: "rgba(255,255,255,0.85)",
  schedDesc: "rgba(255,255,255,0.75)",
  divider: "rgba(255,255,255,0.15)",
  heading: "var(--font-heading), Rajdhani, sans-serif",
  bodyFont: "var(--font-body), Inter, sans-serif",
} as const;

/**
 * Slide canvas dimensions. Mirrors the Python deck's `@page { size: 13.333in
 * 7.5in }` (16:9 at 1280x720 base). The HTML viewer renders these as a CSS
 * aspect-ratio container so the deck stays proportional on every viewport.
 */
export const SLIDE_DIMENSIONS = {
  widthIn: 13.333,
  heightIn: 7.5,
  aspectRatio: "13.333 / 7.5",
} as const;

/**
 * Cinematic gradient overlay presets keyed by overlayDirection on the slide
 * row. Matches the four most-used overlays in the Python deck: right (cover
 * and the stats / list / tone slides), bottom (production approach), top
 * (camera and high-speed), left (mirror of right for flipped backgrounds).
 */
export const OVERLAY_PRESETS: Record<string, string> = {
  right:
    "linear-gradient(to right, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.3) 100%)",
  bottom:
    "linear-gradient(to bottom, rgba(0,0,0,0.25) 0%, rgba(0,0,0,0.5) 50%, rgba(0,0,0,0.8) 100%)",
  top: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.5) 35%, rgba(0,0,0,0.35) 60%, rgba(0,0,0,0.45) 100%)",
  left: "linear-gradient(to left, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.3) 100%)",
};

/**
 * Fallback overlay when overlayDirection is null or unrecognized. Same as the
 * Python `slide_bg()` default: top-to-bottom darkening so body copy reads
 * against any cover-fit image.
 */
export const DEFAULT_OVERLAY =
  "linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.5) 40%, rgba(0,0,0,0.72) 100%)";

export function overlayForDirection(direction: string | null | undefined): string {
  if (!direction) return DEFAULT_OVERLAY;
  return OVERLAY_PRESETS[direction] ?? DEFAULT_OVERLAY;
}
