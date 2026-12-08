export interface ScopeCorrectionRecord {
  title?: string | null;
  scopeCorrectionNotes?: string | null;
  scopeCorrectionAt?: Date | string | null;
}

function cleanCorrection(value: string | null | undefined) {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

export function buildScopeCorrectionBlock({
  current,
  recent = [],
}: {
  current: ScopeCorrectionRecord;
  recent?: ScopeCorrectionRecord[];
}) {
  const currentNotes = cleanCorrection(current.scopeCorrectionNotes);
  const recentNotes = recent
    .map((item) => ({
      title: item.title?.trim() || "Untitled brief",
      notes: cleanCorrection(item.scopeCorrectionNotes),
    }))
    .filter((item) => item.notes.length > 0)
    .slice(0, 5);

  if (!currentNotes && recentNotes.length === 0) return "";

  return [
    "",
    "",
    "PRODUCER CORRECTION MEMORY",
    currentNotes
      ? [
          "Current brief correction:",
          currentNotes,
          "Treat this correction as hard guidance for the regenerated scope packet. If the prior scope snapshot conflicts with this correction, trust the raw brief plus this producer correction.",
        ].join("\n")
      : null,
    recentNotes.length > 0
      ? [
          "Recent producer corrections from other scope reads:",
          ...recentNotes.map(
            (item, index) => `${index + 1}. ${item.title}: ${item.notes}`,
          ),
          "Use these as cautionary pattern memory only. Do not copy project-specific facts into this brief unless the current raw brief supports them.",
        ].join("\n")
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}
