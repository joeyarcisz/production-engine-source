// Paper-surface replacements for the dark-tuned status hexes in lib/cast-types.ts.
// cast-types.ts is frozen because the dark cast pipeline kanban consumes it
// directly; every surface that renders these chips on the cream admin canvas
// (CastTab, cast detail, deliverables, the shared badge components) maps the
// hex through here instead. Unknown hexes fall back to slate so a new config
// entry can never ship a washed-out chip on paper.
const DARK_TO_PAPER: Record<string, string> = {
  "#9E9E9E": "#4a5560", // gray -> slate
  "#707070": "#4a5560",
  "#555555": "#4a5560",
  "#78909C": "#4a5560",
  "#2196F3": "#2f6b7a", // blue -> book teal
  "#1565C0": "#2f6b7a",
  "#4CAF50": "#3b654d", // green -> paper green
  "#00C853": "#3b654d",
  "#66BB6A": "#3b654d",
  "#F5A623": "#8a6228", // amber/gold -> paper amber
  "#FFD700": "#8a6228",
  "#FF6F00": "#96522a", // orange -> burnt
  "#FF5252": "#7e2f2f", // red -> maroon
  "#7C4DFF": "#5b4a6b", // violet/purple -> plum
  "#9C27B0": "#5b4a6b",
};

export function paperChipColor(darkHex: string): string {
  return DARK_TO_PAPER[darkHex.toUpperCase()] ?? "#4a5560";
}
