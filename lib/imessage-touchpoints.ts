export const IMESSAGE_TOUCH_ACTION = "imessage_touchpoint";
export const IMESSAGE_TOUCH_CHANNEL = "imessage";
export const IMESSAGE_SNAPSHOT_IMPORT = "recent-imessage-contacts-md";

export function normalizeExactUsPhone(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return null;
}

export function normalizeExactEmail(
  value: string | null | undefined,
): string | null {
  if (!value || value.includes("*")) return null;
  const normalized = value.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)
    ? normalized
    : null;
}

export interface RecentImessageContactEntry {
  rank: number;
  headingName: string;
  displayName: string;
  handle: string | null;
  service: string | null;
  sourceChatOrder: number | null;
  originalUniqueOrder: number | null;
  contactMatchMethod: string | null;
  contactName: string | null;
  organization: string | null;
  phones: string[];
  emails: string[];
}

export interface RecentImessageParseResult {
  generatedAtLabel: string | null;
  entries: RecentImessageContactEntry[];
}

export interface ImessageTouchMetadata {
  channel: typeof IMESSAGE_TOUCH_CHANNEL;
  action: typeof IMESSAGE_TOUCH_ACTION;
  personId?: string;
  curatedRank?: number;
  sourceChatOrder?: number;
  originalUniqueOrder?: number;
  sourceGeneratedAt?: string;
  sourceDocument?: string;
  sourceKey?: string;
  service?: string;
  contactMatchMethod?: string;
  importedFrom?: string;
}

function firstLineValue(section: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = section.match(new RegExp(`^- \\*\\*${escaped}:\\*\\*\\s*(.+)$`, "m"));
  return match?.[1]?.trim() || null;
}

function parseIntegerValue(raw: string | null): number | null {
  if (!raw) return null;
  const match = raw.match(/\d+/);
  if (!match) return null;
  const value = Number.parseInt(match[0], 10);
  return Number.isFinite(value) ? value : null;
}

function cleanBulletValue(line: string): string {
  return line
    .replace(/^\s*-\s*/, "")
    .replace(/^\*\*[^*]+:\*\*\s*/, "")
    .replace(/^(?:mobile|iphone|phone|cell|home|work|office|main|other):\s*/i, "")
    .trim();
}

function uniquePush(values: string[], value: string | null | undefined): void {
  const trimmed = value?.trim();
  if (!trimmed) return;
  const key = trimmed.toLowerCase();
  if (!values.some((v) => v.toLowerCase() === key)) values.push(trimmed);
}

function extractEmail(value: string): string | null {
  return normalizeExactEmail(value);
}

function isUsablePhone(value: string): boolean {
  if (value.includes("****")) return false;
  return value.replace(/\D/g, "").length >= 7;
}

function collectListValues(section: string, heading: "Phones" | "Emails"): string[] {
  const values: string[] = [];
  const lines = section.split("\n");
  let collecting = false;
  for (const line of lines) {
    if (line.trim() === `- **${heading}:**`) {
      collecting = true;
      continue;
    }
    if (!collecting) continue;
    if (/^- \*\*[^*]+:\*\*/.test(line.trim())) break;
    if (!/^\s+-\s+/.test(line)) continue;
    const cleaned = cleanBulletValue(line);
    if (heading === "Emails") {
      uniquePush(values, extractEmail(cleaned));
    } else if (isUsablePhone(cleaned)) {
      uniquePush(values, cleaned);
    }
  }
  return values;
}

export function parseRecentImessageContactsMarkdown(
  markdown: string,
): RecentImessageParseResult {
  const generatedAtLabel =
    markdown.match(/^Generated:\s*(.+)$/m)?.[1]?.trim() || null;
  const matches = Array.from(
    markdown.matchAll(/^##\s+(\d+)\.\s+(.+?)\s*$/gm),
  );

  const entries: RecentImessageContactEntry[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const start = match.index ?? 0;
    const end = matches[i + 1]?.index ?? markdown.length;
    const section = markdown.slice(start, end);
    const rank = Number.parseInt(match[1], 10);
    const headingName = match[2].trim();

    const displayName = firstLineValue(section, "Messages display name") || headingName;
    const handle = firstLineValue(section, "Messages handle");
    const service = firstLineValue(section, "Service");
    const sourceChatOrder = parseIntegerValue(
      firstLineValue(section, "Source chat order"),
    );
    const originalUniqueOrder = parseIntegerValue(
      firstLineValue(section, "Original unique participant order before exclusions"),
    );
    const contactMatchMethod = firstLineValue(section, "Contact match method");
    const contactName = firstLineValue(section, "Name");
    const organization = firstLineValue(section, "Organization");
    const emails = collectListValues(section, "Emails");
    const phones = collectListValues(section, "Phones");

    if (handle) {
      if (handle.includes("@")) uniquePush(emails, extractEmail(handle));
      else if (isUsablePhone(handle)) uniquePush(phones, handle);
    }

    entries.push({
      rank,
      headingName,
      displayName,
      handle,
      service,
      sourceChatOrder,
      originalUniqueOrder,
      contactMatchMethod,
      contactName,
      organization,
      phones,
      emails,
    });
  }

  return { generatedAtLabel, entries };
}

export function metadataRecord(
  metadata: unknown,
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null;
  }
  return metadata as Record<string, unknown>;
}

export function isImessageTouchMetadata(
  metadata: unknown,
  action?: string | null,
): boolean {
  const record = metadataRecord(metadata);
  return (
    action === IMESSAGE_TOUCH_ACTION ||
    record?.channel === IMESSAGE_TOUCH_CHANNEL ||
    record?.action === IMESSAGE_TOUCH_ACTION
  );
}

export function metadataNumber(
  metadata: unknown,
  key: string,
): number | null {
  const record = metadataRecord(metadata);
  const value = record?.[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
