// Board paper design system: single source of truth for all board visual tokens.
//
// The Board used to be the one workspace surface left on its own dark canvas.
// It now sits on the same paper as every other /app page (Joey, 2026-09-18:
// "get away from all the dark background stuff"), so these values are the
// `.admin-paper` palette in app/globals.css: ground #e9e4d9, stock #fffaf2,
// card border #d8cdbb, ink #221d18, muted #6b6156. The board keeps painting
// with inline values rather than utility classes: the page's unlayered
// `.admin-paper button` rule outranks every utility, while an inline style
// outranks the rule. Change a value here and in globals.css together.

export const CARD = {
  bg: '#fffdf8',
  border: '#d8cdbb',
  borderHover: '#c0b096',
  radius: '12px',
  shadow: '0 1px 0 rgba(34,29,24,0.06), 0 8px 20px -12px rgba(34,29,24,0.35)',
  shadowHover: '0 1px 0 rgba(34,29,24,0.08), 0 14px 30px -14px rgba(34,29,24,0.45)',
  transition: 'all 150ms ease',
} as const;

// Selection, the active tool and focus all use the paper blue: 5.43:1 against
// the ground, so the outline reads as a mark rather than a glow.
export const SELECTION = {
  color: '#2e5b96',
  outline: '2px solid #2e5b96',
  outlineOffset: '3px',
  glow: '0 0 0 3px rgba(46,91,150,0.2), 0 8px 20px -12px rgba(34,29,24,0.35)',
  halo: '0 0 0 6px rgba(46,91,150,0.12)',
  tint: 'rgba(46,91,150,0.1)',
  tintBorder: 'rgba(46,91,150,0.35)',
} as const;

// Paper has no legible tier below muted: #6b6156 is 4.77:1 on the ground and
// 5.9:1 on a card, and anything paler drops under 4.5:1. Placeholders, counts,
// captions and metadata all use it.
export const TEXT = {
  primary: '#221d18',
  secondary: '#5d5348',
  muted: '#6b6156',
} as const;

export const CANVAS = {
  bg: '#e9e4d9',
  gridDot: '#cdc4b3',
  gridSize: 24,
  snapSize: 12,
  // Connectors are graphics, not text: 3.05:1 on the ground clears the 3:1
  // floor for a non-text mark.
  line: '#8d8069',
  guide: '#d13a3a',
} as const;

// The frame around the canvas: tool rail, back bar, unsorted tray, context
// menu, search and the rich-text toolbar. Stock, one step lighter than the
// ground, so the frame reads as paper laid on the table.
export const PANEL = {
  bg: '#fffaf2',
  border: '#d8cdbb',
  hover: 'rgba(47,41,34,0.06)',
  shadow: '0 1px 0 rgba(34,29,24,0.06), 0 18px 40px -18px rgba(34,29,24,0.4)',
} as const;

export const COLUMN = {
  bg: '#f4efe6',
  border: '#d8cdbb',
} as const;

export const DANGER = {
  ink: '#7e2f2f',
  tint: 'rgba(126,47,47,0.1)',
  tintBorder: 'rgba(126,47,47,0.35)',
} as const;

// Badges laid over a photo (Expand, open link). They sit on the image, not on
// the paper, so they stay a dark scrim with stock ink whatever the ground is.
export const OVERLAY = {
  bg: 'rgba(34,29,24,0.72)',
  ink: '#fffaf2',
} as const;

export interface AccentColor {
  name: string;
  /** The value stored on BoardElement.color and Board.color. Rows already
   *  carry it, so it never changes. */
  value: string;
  /** What the accent paints on paper. The stored values are pastels made to
   *  glow on near-black and read about 2:1 on cream, so each one is drawn in
   *  its hue deepened to the paper palette in app/globals.css. */
  paper: string;
  gradient: string;
}

export const ACCENT_COLORS: AccentColor[] = [
  { name: 'Blue', value: '#4488ff', paper: '#2e5b96', gradient: 'linear-gradient(135deg, #2e5b96, #4a74ad)' },
  { name: 'Green', value: '#44cc88', paper: '#385f49', gradient: 'linear-gradient(135deg, #385f49, #527a62)' },
  { name: 'Amber', value: '#c9a84c', paper: '#8a6228', gradient: 'linear-gradient(135deg, #8a6228, #a57b3c)' },
  { name: 'Red', value: '#c95050', paper: '#7e2f2f', gradient: 'linear-gradient(135deg, #7e2f2f, #9a4747)' },
  { name: 'Purple', value: '#9b7fff', paper: '#5b3f7e', gradient: 'linear-gradient(135deg, #5b3f7e, #755a98)' },
  { name: 'Teal', value: '#5fb8b8', paper: '#1f5f5a', gradient: 'linear-gradient(135deg, #1f5f5a, #397a74)' },
  { name: 'Pink', value: '#c95090', paper: '#8a2f62', gradient: 'linear-gradient(135deg, #8a2f62, #a4497c)' },
  { name: 'Slate', value: '#708090', paper: '#4f5b66', gradient: 'linear-gradient(135deg, #4f5b66, #69757f)' },
] as const;

/** The paper rendering of a stored accent. Unknown values pass through. */
export function paperAccent(color: string | null | undefined): string | null {
  if (!color) return null;
  return ACCENT_COLORS.find((ac) => ac.value === color)?.paper ?? color;
}

export const COMMENT = {
  bg: '#f7eed9',
  border: 'rgba(138,98,40,0.3)',
  borderHover: 'rgba(138,98,40,0.5)',
  // 6.1:1 on the comment's own amber stock.
  text: '#75521e',
  pointerBg: '#f7eed9',
} as const;

// The type label is text on a 15% tint of its own colour, so every value is a
// deep paper hue: the lightest of them, blue, is 5.4:1 on its tint.
export const FILE_TYPE_COLORS: Record<string, string> = {
  pdf: '#7e2f2f',
  doc: '#2e5b96',
  docx: '#2e5b96',
  xls: '#385f49',
  xlsx: '#385f49',
  ppt: '#75521e',
  pptx: '#75521e',
  zip: '#4f5b66',
  rar: '#4f5b66',
  png: '#5b3f7e',
  jpg: '#5b3f7e',
  jpeg: '#5b3f7e',
  gif: '#5b3f7e',
  svg: '#5b3f7e',
  mp4: '#8a2f62',
  mov: '#8a2f62',
  mp3: '#1f5f5a',
  wav: '#1f5f5a',
  default: '#4f5b66',
};

export function getFileTypeColor(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return FILE_TYPE_COLORS[ext] ?? FILE_TYPE_COLORS.default;
}

export function getFileTypeLabel(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return ext.slice(0, 4).toUpperCase();
}
