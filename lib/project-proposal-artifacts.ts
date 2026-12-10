export const PROPOSAL_SOURCE_NOTE = "proposal:source";
export const PROPOSAL_ASSET_NOTE_PREFIX = "proposal:asset";

export interface ProposalProjectFile {
  id: string;
  fileName: string;
  fileType: string | null;
  blobUrl: string;
  notes: string | null;
  /** "producer" or "client". Required so every caller selects it. */
  uploadedBy: string | null;
}

/**
 * Only a file the production team uploaded can be the proposal page itself.
 * A portal client's upload must never be served as the team's proposal,
 * however it is named or noted. A client's image can still be one of the
 * proposal's assets once a producer maps it ("Map asset"): an asset loads as
 * an image or a download, never as the page, and a client's own note cannot
 * map it, because the portal upload strips proposal directives.
 */
function isTeamFile(file: ProposalProjectFile): boolean {
  return file.uploadedBy !== "client";
}

export interface ProposalAssetReference { file: ProposalProjectFile; path: string }
export interface ProposalAssetHref { path: string; href: string }
export type ProposalFileDirective = { kind: "source" } | { kind: "asset"; path: string };

function noteLines(notes: string | null): string[] {
  return notes?.split(/\r?\n|;/).map((line) => line.trim()).filter(Boolean) ?? [];
}

export function normalizeProposalAssetPath(input: string): string | null {
  let candidate = input.trim().replace(/\\/g, "/");
  if ((candidate.startsWith('"') && candidate.endsWith('"')) || (candidate.startsWith("'") && candidate.endsWith("'"))) candidate = candidate.slice(1, -1).trim();
  if (!candidate || candidate.startsWith("/") || candidate.startsWith("//") || candidate.startsWith("#") || candidate.startsWith("?") || /^[a-z][a-z0-9+.-]*:/i.test(candidate)) return null;
  const pathOnly = candidate.split(/[?#]/, 1)[0] ?? "";
  let decoded: string;
  try { decoded = decodeURI(pathOnly); } catch { decoded = pathOnly; }
  const segments: string[] = [];
  for (const segment of decoded.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") return null;
    segments.push(segment);
  }
  return segments.length ? segments.join("/") : null;
}

export function readProposalFileDirective(notes: string | null): ProposalFileDirective | null {
  for (const line of noteLines(notes)) {
    if (/^@?proposal\s*:?\s*source$/i.test(line)) return { kind: "source" };
    const match = line.match(/^@?proposal\s*:?\s*asset(?:\s*[:=]\s*|\s+)(.+)$/i) ?? line.match(/\bproposal\s+asset\s*:\s*(.+)$/i);
    if (match) { const path = normalizeProposalAssetPath(match[1] ?? ""); if (path) return { kind: "asset", path }; }
  }
  return null;
}

function isHtml(file: ProposalProjectFile): boolean {
  const type = file.fileType?.toLowerCase() ?? "";
  const name = file.fileName.toLowerCase();
  return type.includes("text/html") || type.includes("application/xhtml") || name.endsWith(".html") || name.endsWith(".htm");
}

export function findProposalSourceFile(allFiles: readonly ProposalProjectFile[]): ProposalProjectFile | null {
  const files = allFiles.filter(isTeamFile);
  const marked = files.find((file) => readProposalFileDirective(file.notes)?.kind === "source" && isHtml(file));
  if (marked) return marked;
  const candidates = files.filter((file) => isHtml(file) && /\bproposal\b/i.test(file.fileName));
  return candidates.length === 1 ? candidates[0] : null;
}

export function collectProposalAssetReferences(files: readonly ProposalProjectFile[]): ProposalAssetReference[] {
  const seen = new Set<string>();
  const result: ProposalAssetReference[] = [];
  for (const file of files) {
    const directive = readProposalFileDirective(file.notes);
    if (directive?.kind !== "asset" || seen.has(directive.path)) continue;
    seen.add(directive.path); result.push({ file, path: directive.path });
  }
  return result;
}

export function clearProposalFileDirective(notes: string | null): string | null {
  const kept = noteLines(notes).filter((line) => readProposalFileDirective(line) === null);
  return kept.length ? kept.join("\n") : null;
}

export function setProposalSourceDirective(notes: string | null): string {
  const kept = clearProposalFileDirective(notes);
  return kept ? `${kept}\n${PROPOSAL_SOURCE_NOTE}` : PROPOSAL_SOURCE_NOTE;
}

export function setProposalAssetDirective(notes: string | null, path: string): string | null {
  const normalized = normalizeProposalAssetPath(path);
  if (!normalized) return null;
  const kept = clearProposalFileDirective(notes);
  const directive = `${PROPOSAL_ASSET_NOTE_PREFIX} ${normalized}`;
  return kept ? `${kept}\n${directive}` : directive;
}

function rewriteUrl(value: string, lookup: ReadonlyMap<string, string>): string {
  if (!value || value.startsWith("/") || value.startsWith("//") || value.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  const match = value.match(/^([^?#]*)([?#].*)?$/);
  const path = normalizeProposalAssetPath(match?.[1] ?? "");
  const href = path ? lookup.get(path) : null;
  return href ? `${href}${match?.[2] ?? ""}` : value;
}

export function rewriteProposalAssetReferences(html: string, assets: readonly ProposalAssetHref[]): string {
  const lookup = new Map<string, string>();
  for (const asset of assets) { const path = normalizeProposalAssetPath(asset.path); if (path && !lookup.has(path)) lookup.set(path, asset.href); }
  if (!lookup.size) return html;
  let result = html.replace(/\b(src|href|poster|data-src|data-href|xlink:href)=("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (match, attr: string, _quoted: string, double?: string, single?: string, raw?: string) => {
    const value = double ?? single ?? raw ?? ""; const next = rewriteUrl(value, lookup); if (next === value) return match;
    return double !== undefined ? `${attr}="${next}"` : single !== undefined ? `${attr}='${next}'` : `${attr}=${next}`;
  });
  result = result.replace(/\bsrcset=("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (match, _quoted: string, double?: string, single?: string, raw?: string) => {
    const value = double ?? single ?? raw ?? "";
    const next = value.split(",").map((candidate) => { const parts = candidate.trim().split(/\s+/); if (!parts[0]) return candidate; parts[0] = rewriteUrl(parts[0], lookup); return parts.join(" "); }).join(", ");
    if (next === value) return match; return double !== undefined ? `srcset="${next}"` : single !== undefined ? `srcset='${next}'` : `srcset=${next}`;
  });
  return result.replace(/url\(\s*("([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi, (match, _quoted: string, double?: string, single?: string, raw?: string) => {
    const value = double ?? single ?? raw?.trim() ?? ""; const next = rewriteUrl(value, lookup); if (next === value) return match;
    return double !== undefined ? `url("${next}")` : single !== undefined ? `url('${next}')` : `url(${next})`;
  });
}
