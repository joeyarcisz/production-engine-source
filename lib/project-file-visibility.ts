const INTERNAL_FILE_DIRECTIVE_RE =
  /^@?(?:internal|visibility)\s*:?\s*(?:source|only|internal)?$/i;

export function isInternalProjectFile(file: { notes: string | null }): boolean {
  if (!file.notes) return false;
  return file.notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => INTERNAL_FILE_DIRECTIVE_RE.test(line));
}

export function addInternalProjectFileDirective(notes: string | null): string {
  const current = notes?.trim();
  if (isInternalProjectFile({ notes: current || null })) {
    return current || "internal:source";
  }
  return current ? `${current}\ninternal:source` : "internal:source";
}
