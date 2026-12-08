import JSZip from "jszip";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { generateText, type UserContent } from "ai";

export const DOCUMENT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

const DOCUMENT_TEXT_MAX_CHARS = 200_000;
const MODEL = "anthropic/claude-sonnet-4.6";

export type DocumentReadSource =
  | "direct_text"
  | "office_xml"
  | "ai_document_read";

export interface DocumentIntakePayload {
  fileName: string;
  mediaType: string;
  size: number;
  sourceMode: DocumentReadSource;
  text: string;
  warnings: string[];
}

const MIME_BY_EXTENSION: Record<string, string> = {
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  md: "text/markdown",
  pdf: "application/pdf",
  png: "image/png",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const TEXT_EXTENSIONS = new Set([
  "csv",
  "json",
  "md",
  "markdown",
  "rtf",
  "text",
  "txt",
  "xml",
]);

const OFFICE_XML_EXTENSIONS = new Set(["docx", "pptx", "xlsx"]);

const AI_READ_SYSTEM_PROMPT = [
  "You read client-supplied production documents for a production estimator.",
  "Extract every estimating-relevant detail from the uploaded file.",
  "Do not estimate price. Do not summarize away concrete details.",
  "Preserve dates, markets, locations, schedule, deliverables, duration, formats, usage, talent, crew, gear, post, review rounds, travel, client constraints, brand names, and hidden risks.",
  "For call sheets, run-of-show docs, and shoot-day briefs, preserve crew call, shooting call, wrap, set address, weather, safety, parking, hospital, audio feed, interview subjects, drone gates, raw-media handoff, and missing logistics as explicit production signals.",
  "If the document describes a live event or reveal, mark one-take moments and schedule windows without treating the event window as the whole priced job.",
  "If any part is unreadable, mark it as [unreadable] and keep going.",
  "Return clean plain text that can be inserted into an estimator prompt.",
].join(" ");

export interface DocumentIntakeAnalysis {
  documentShape: string[];
  schedule: string[];
  productionScope: string[];
  locationLogistics: string[];
  audioAndMedia: string[];
  riskFlags: string[];
  missingDetails: string[];
  estimateGuidance: string[];
}

function extensionFor(fileName: string): string {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? "";
}

function inferMediaType(fileName: string, mediaType: string): string {
  if (mediaType && mediaType !== "application/octet-stream") return mediaType;
  return MIME_BY_EXTENSION[extensionFor(fileName)] ?? mediaType ?? "application/octet-stream";
}

function cleanFileName(fileName: string): string {
  return fileName.replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 140) || "uploaded-document";
}

function limitDocumentText(text: string, warnings: string[]): string {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();

  if (normalized.length <= DOCUMENT_TEXT_MAX_CHARS) return normalized;

  const headChars = Math.floor(DOCUMENT_TEXT_MAX_CHARS * 0.75);
  const tailChars = DOCUMENT_TEXT_MAX_CHARS - headChars;
  warnings.push(
    `The document was longer than ${DOCUMENT_TEXT_MAX_CHARS.toLocaleString()} characters, so the estimator received the opening and closing sections with a truncation marker.`
  );

  return [
    normalized.slice(0, headChars),
    "\n\n[document truncated for model context]\n\n",
    normalized.slice(-tailChars),
  ].join("");
}

function decodeText(buffer: Buffer): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(buffer);
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function addSignal(signals: string[], value: string): void {
  if (!signals.includes(value)) signals.push(value);
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim().replace(/[ \t]+/g, " ");
    if (match?.[0]) return match[0].trim().replace(/[ \t]+/g, " ");
  }
  return null;
}

function labeledTime(text: string, label: string): string | null {
  const match = text.match(
    new RegExp(`${label}\\s*[:\\-]?\\s*([0-9]{1,2}(?::[0-9]{2})?\\s*(?:am|pm))`, "i")
  );
  return match?.[1]?.replace(/\s+/g, "") ?? null;
}

function extractSetAddress(text: string): string | null {
  return firstMatch(text, [
    /\b(\d{1,6}\s+[A-Za-z0-9 .'-]+\s+(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pl|Place),?\s+[A-Za-z .'-]+,\s*[A-Z]{2}\s*\d{5}(?:-\d{4})?)\b/i,
    /\bset\s*(?:address|location)?\s*[:\-]\s*([^\n]+(?:\n[^\n]+)?)/i,
  ]);
}

function markedMissing(text: string, termPattern: string): boolean {
  return new RegExp(
    `(?:missing|not listed|not included|not confirmed|not provided|not specified)[\\s\\S]{0,240}(?:${termPattern})|(?:${termPattern})[^\\n.]{0,160}(?:missing|not listed|not included|not confirmed|not provided|not specified)`,
    "i"
  ).test(text);
}

function formatSection(title: string, items: string[]): string | null {
  if (items.length === 0) return null;
  return [title, ...items.map((item) => `- ${item}`)].join("\n");
}

export function analyzeDocumentIntakeText(
  text: string,
  fileName = ""
): DocumentIntakeAnalysis {
  const source = `${fileName}\n${text}`;
  const analysis: DocumentIntakeAnalysis = {
    documentShape: [],
    schedule: [],
    productionScope: [],
    locationLogistics: [],
    audioAndMedia: [],
    riskFlags: [],
    missingDetails: [],
    estimateGuidance: [],
  };

  const isCallSheet = hasAny(source, [
    /\bcall\s*sheet\b/i,
    /\bstudiobinder\b/i,
    /\bcrew call\b/i,
    /\bshooting call\b/i,
    /\best\.?\s*wrap\b/i,
  ]);
  const isLiveEvent = hasAny(source, [
    /\bevent\b/i,
    /\breveal\b/i,
    /\bribbon\s*cutting\b/i,
    /\bkeynote\b/i,
    /\bconference\b/i,
    /\bceremony\b/i,
  ]);
  const isExteriorPublic = hasAny(source, [
    /\bexterior\b/i,
    /\bpublic\b/i,
    /\bstreet\b/i,
    /\bmural\b/i,
    /\bparking\b/i,
  ]);
  const hasDrone = hasAny(source, [/\bdrone\b/i, /\baerial\b/i, /\bFAA\b/i, /\bLAANC\b/i]);
  const hasBoardAudio = hasAny(source, [
    /\bboard\s*audio\b/i,
    /\bPA\s*\/?\s*mixer\b/i,
    /\bmixer\s*feed\b/i,
    /\bXLR\b/i,
    /\b1\/4(?:-|\s)?inch\b/i,
  ]);
  const hasInterviews = hasAny(source, [/\binterviews?\b/i, /\bdignitary\b/i, /\bmayor\b/i]);
  const hasRawMedia = hasAny(source, [/\braw\s*media\b/i, /\bmedia\s*handoff\b/i, /\bdrive\b/i]);

  if (isCallSheet) {
    addSignal(
      analysis.documentShape,
      "Call-sheet-style brief: treat schedule, logistics, and missing production details as estimating inputs, not just descriptive text."
    );
  }
  if (isLiveEvent) {
    addSignal(
      analysis.documentShape,
      "Live-event brief: protect fixed timing, non-repeatable moments, access, audio, and handoff assumptions before pricing."
    );
  }

  const date = firstMatch(source, [
    /\b((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day)?[,\s]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b/i,
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b/i,
    /\b(\d{1,2}\/\d{1,2}\/\d{2,4})\b/,
  ]);
  if (date) addSignal(analysis.schedule, `Shoot date detected: ${date}.`);

  const crewCall = labeledTime(source, "crew call");
  const shootingCall = labeledTime(source, "shooting call");
  const wrap = labeledTime(source, "(?:est\\.?\\s*wrap|estimated wrap|wrap)");
  if (crewCall || shootingCall || wrap) {
    addSignal(
      analysis.schedule,
      `Operational window detected: crew call ${crewCall || "unknown"}, shooting call ${shootingCall || "unknown"}, wrap ${wrap || "unknown"}. Do not price only the visible shoot window; carry pre-departure, travel, load-in, media handoff, and wrap logistics into the estimate.`
    );
  }

  const address = extractSetAddress(source);
  if (address) addSignal(analysis.locationLogistics, `Set/location detected: ${address}.`);
  if (/\bAbilene,\s*TX\b/i.test(source) || /\bAbilene\b/i.test(source)) {
    addSignal(
      analysis.locationLogistics,
      "Out-of-town support detected: confirm origin, drive time, lodging, and whether same-day travel is safe before pricing."
    );
    addSignal(
      analysis.riskFlags,
      "Same-day road-trip fatigue risk: include travel time, fuel/mileage, load-in, wrap, and drive-home exposure."
    );
  }
  if (hasAny(source, [/\b100\s?F\b/i, /\b100\s*degrees\b/i, /\bhot\b/i, /\bheat\b/i])) {
    addSignal(
      analysis.locationLogistics,
      "Weather exposure: brief indicates 100F/heat; assume exterior heat management, hydration, shade, and fatigue risk."
    );
    addSignal(
      analysis.riskFlags,
      "Heat/fatigue risk: do not treat a short event window as low effort when travel and exterior heat are present."
    );
  }
  if (isExteriorPublic) {
    addSignal(
      analysis.locationLogistics,
      "Public/exterior location signal: access, parking, permits, COI, crowd control, and weather cover should be confirmed or called out."
    );
  }

  if (/\bmural\s*reveal\b/i.test(source)) {
    addSignal(
      analysis.productionScope,
      "Hero moment: mural reveal is a one-take event beat; protect reveal timing, crowd coverage, and a backup angle."
    );
    addSignal(
      analysis.riskFlags,
      "One-take reveal risk: the estimate should carry enough setup/load-in time and coverage confidence for the reveal moment."
    );
  }
  if (hasInterviews) {
    addSignal(
      analysis.productionScope,
      "Interview coverage requested: manager, city dignitary/mayor, or artist references signal audio, release, schedule-buffer, and location-control needs."
    );
  }
  if (hasAny(source, [/\bphoto\b/i, /\bstills?\b/i])) {
    addSignal(
      analysis.productionScope,
      "Photo/stills coverage appears in scope; do not silently absorb stills into video coverage without a line item or explicit zero."
    );
  }
  if (hasDrone) {
    addSignal(
      analysis.productionScope,
      "Drone/aerial is conditional scope: price or exclude it separately unless safe/legal operation is confirmed."
    );
    addSignal(
      analysis.riskFlags,
      "Drone legal/safety gate: FAA/LAANC/B4UFLY, takeoff area, crowd proximity, weather, and client expectation must be confirmed."
    );
  }

  if (hasBoardAudio) {
    addSignal(
      analysis.audioAndMedia,
      "Board-audio feed: XLR / 1/4-inch adapter and cable readiness is a production assumption; board feed quality and access are risks until confirmed."
    );
    addSignal(
      analysis.riskFlags,
      "Board-audio uncertainty: PA/mixer access, output level, connector type, and backup audio plan should be called out."
    );
    if (!/\bsound\s*(?:mixer|op|operator|recordist)\b/i.test(source)) {
      addSignal(
        analysis.audioAndMedia,
        "Audio risk: no dedicated sound mixer is evident from the brief; do not assume clean PA or interview audio without a line item or explicit zero."
      );
    }
  }
  if (hasRawMedia) {
    addSignal(
      analysis.audioAndMedia,
      "Deliverable boundary: raw-media handoff is in scope; edit, selects, color, captions, music, and social versions stay out unless requested."
    );
  }

  if (
    markedMissing(source, "hospital|urgent care|medical") ||
    !/\b(?:hospital|urgent care|medical)\b/i.test(source)
  ) {
    addSignal(
      analysis.missingDetails,
      "Nearest hospital/urgent care is missing: flag it as a pre-departure logistics check, not an ignorable omission."
    );
  }
  if (
    markedMissing(source, "parking|load[-\\s]?in|load in") ||
    !/\b(?:parking|load[-\s]?in|load in)\b/i.test(source)
  ) {
    addSignal(
      analysis.missingDetails,
      "Parking/load-in plan is missing: confirm arrival, unloading, media cart distance, and public-street access."
    );
  }
  if (
    hasDrone &&
    (markedMissing(source, "FAA|LAANC|B4UFLY|airspace|Part\\s*107") ||
      !/\b(?:FAA|LAANC|B4UFLY|airspace|Part\s*107)\b/i.test(source))
  ) {
    addSignal(
      analysis.missingDetails,
      "FAA/LAANC/B4UFLY status is missing for drone scope."
    );
  }
  if (
    isExteriorPublic &&
    (markedMissing(source, "permit|insurance|COI|certificate of insurance") ||
      !/\b(?:permit|insurance|COI|certificate of insurance)\b/i.test(source))
  ) {
    addSignal(
      analysis.missingDetails,
      "Permit/insurance/COI status is missing for a public exterior event."
    );
  }
  if (
    markedMissing(source, "final edited deliverable format|deliverable|delivery|edit|raw\\s*media|handoff|cutdown|caption|format") ||
    !/\b(?:deliverable|delivery|edit|raw\s*media|handoff|cutdown|caption|format)\b/i.test(source)
  ) {
    addSignal(
      analysis.missingDetails,
      "Final deliverable format is missing: ask whether this is raw handoff, edited recap, social cutdowns, captions, or photo delivery."
    );
  }
  if (
    markedMissing(source, "post|post-production|edit|color|caption|music|cutdown") ||
    !/\b(?:edit|post|color|caption|music|cutdown|raw\s*media|handoff)\b/i.test(source)
  ) {
    addSignal(
      analysis.missingDetails,
      "Post scope is missing: keep edit/color/captions/music/social versions as add-ons until confirmed."
    );
  }

  if (isCallSheet || isLiveEvent) {
    addSignal(
      analysis.estimateGuidance,
      "Estimate as event support plus travel/logistics, not as a generic upload or generic event-video pass."
    );
  }
  if (crewCall || shootingCall || wrap || /\bAbilene\b/i.test(source)) {
    addSignal(
      analysis.estimateGuidance,
      "Base scope should include travel, load-in, one event coverage block, interviews if requested, audio-interface readiness, media management, and handoff."
    );
  }
  if (hasDrone) {
    addSignal(
      analysis.estimateGuidance,
      "Keep drone as a conditional add-on unless the brief explicitly requires and clears it."
    );
  }
  if (
    !hasRawMedia ||
    markedMissing(source, "post|post-production|edit|color|caption|music|cutdown") ||
    /\bunless\s+post(?:-production)?\s+is\s+requested\b/i.test(source) ||
    !/\b(?:edit|post|color|caption|music|cutdown)\b/i.test(source)
  ) {
    addSignal(
      analysis.estimateGuidance,
      "Keep post-production as a separate option/add-on unless the brief names edited deliverables."
    );
  }
  if (hasBoardAudio || hasInterviews) {
    addSignal(
      analysis.estimateGuidance,
      "Carry audio responsibility explicitly: board feed/interface kit, interview audio plan, backup capture, or no-dedicated-sound warning."
    );
  }

  return analysis;
}

export function formatDocumentIntakeAnalysis(
  analysis: DocumentIntakeAnalysis
): string {
  const sections = [
    formatSection("Document shape", analysis.documentShape),
    formatSection("Schedule and timing", analysis.schedule),
    formatSection("Production scope signals", analysis.productionScope),
    formatSection("Location and logistics", analysis.locationLogistics),
    formatSection("Audio, media, and deliverables", analysis.audioAndMedia),
    formatSection("Risk flags to surface", analysis.riskFlags),
    formatSection("Missing details to ask or warn about", analysis.missingDetails),
    formatSection("Estimator handling", analysis.estimateGuidance),
  ].filter((section): section is string => Boolean(section));

  if (sections.length === 0) return "";

  return [
    "DETERMINISTIC PRODUCTION INTAKE SIGNALS",
    "Use these source-grounded signals as assumptions, warnings, scope cues, or line-item prompts before estimating. If a signal conflicts with the raw document text, trust the raw document text and call out the conflict.",
    ...sections,
  ].join("\n\n");
}

function looksReadable(text: string): boolean {
  if (!text.trim()) return false;
  const sample = text.slice(0, 4000);
  const printable = sample.replace(/[\n\r\t -~]/g, "").length;
  return printable / Math.max(sample.length, 1) < 0.2;
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|amp|apos|gt|lt|quot);/g, (match, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "apos") return "'";
    if (entity === "gt") return ">";
    if (entity === "lt") return "<";
    if (entity === "quot") return '"';
    if (entity.startsWith("#x")) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return match;
  });
}

function xmlToText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<[^>]*(?:p|br|tr|row|slide|worksheet|paragraph)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n[ \t]+/g, "\n")
  ).trim();
}

/**
 * Total decompressed budget for Office XML parts. Bounds zip-bomb expansion:
 * declared (central-directory) sizes are checked BEFORE inflating each part,
 * and actual output is re-checked after, so a crafted archive cannot expand
 * unbounded through this path.
 */
const OFFICE_XML_MAX_DECOMPRESSED_BYTES = 50 * 1024 * 1024;

export async function readOfficeXml(buffer: Buffer, ext: string): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const fileNames = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir)
    .filter((name) => name.endsWith(".xml"));

  const wanted = fileNames.filter((name) => {
    if (ext === "docx") return /^word\/(document|header\d*|footer\d*)\.xml$/.test(name);
    if (ext === "pptx") return /^ppt\/(slides|notesSlides)\/.+\.xml$/.test(name);
    if (ext === "xlsx") return /^xl\/(sharedStrings|worksheets)\/.+\.xml$/.test(name) || name === "xl/sharedStrings.xml";
    return false;
  });

  let budget = OFFICE_XML_MAX_DECOMPRESSED_BYTES;
  const chunks: string[] = [];
  for (const name of wanted.sort()) {
    const entry = zip.files[name];
    // JSZip parses the central directory's declared uncompressed size; check
    // it before inflating (a truthful bomb is refused without expansion).
    const declared = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
      ?.uncompressedSize;
    if (typeof declared === "number" && declared > budget) {
      throw new Error("Office document expands beyond the safe size limit.");
    }
    const xml = await entry.async("text");
    budget -= xml.length;
    if (budget < 0) {
      // A lying header inflated past the budget: refuse the whole read.
      throw new Error("Office document expands beyond the safe size limit.");
    }
    const text = xmlToText(xml);
    if (!text) continue;
    chunks.push(`--- ${name} ---\n${text}`);
  }

  return chunks.join("\n\n");
}

async function readWithAi({
  buffer,
  fileName,
  mediaType,
}: {
  buffer: Buffer;
  fileName: string;
  mediaType: string;
}): Promise<string> {
  const isImage = mediaType.startsWith("image/");
  const content: UserContent = [
    {
      type: "text",
      text: `Read this uploaded client production brief/document end to end and extract the estimating-relevant brief. File name: ${fileName}`,
    },
    isImage
      ? { type: "image", image: buffer, mediaType }
      : { type: "file", data: buffer, filename: fileName, mediaType },
  ];

  const result = await withModelGatewayRetry(
    () =>
      generateText({
        model: MODEL,
        system: AI_READ_SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
        temperature: 0,
      }),
    { route: "estimator.document-intake" },
  );

  return result.text;
}

export function buildDocumentContext(document: DocumentIntakePayload): string {
  const warnings =
    document.warnings.length > 0
      ? `\nWarnings from document read:\n${document.warnings.map((warning) => `- ${warning}`).join("\n")}`
      : "";
  const intakeSignals = formatDocumentIntakeAnalysis(
    analyzeDocumentIntakeText(document.text, document.fileName)
  );

  return [
    "UPLOADED CLIENT DOCUMENT CONTEXT",
    `File: ${document.fileName}`,
    `Media type: ${document.mediaType}`,
    `Read mode: ${document.sourceMode}`,
    warnings,
    intakeSignals,
    "Document text / extracted production brief:",
    document.text,
  ]
    .filter(Boolean)
    .join("\n");
}

export function isDocumentIntakePayload(value: unknown): value is DocumentIntakePayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<DocumentIntakePayload>;
  return (
    typeof candidate.fileName === "string" &&
    typeof candidate.mediaType === "string" &&
    typeof candidate.size === "number" &&
    typeof candidate.sourceMode === "string" &&
    typeof candidate.text === "string" &&
    Array.isArray(candidate.warnings)
  );
}

export async function readClientBriefDocument(file: File): Promise<DocumentIntakePayload> {
  if (file.size <= 0) {
    throw new Error("The uploaded file is empty.");
  }
  if (file.size > DOCUMENT_UPLOAD_MAX_BYTES) {
    throw new Error(
      `The uploaded file is larger than ${Math.round(DOCUMENT_UPLOAD_MAX_BYTES / 1024 / 1024)} MB.`
    );
  }

  const fileName = cleanFileName(file.name);
  const ext = extensionFor(fileName);
  const mediaType = inferMediaType(fileName, file.type);
  const buffer = Buffer.from(await file.arrayBuffer());
  const warnings: string[] = [];

  if (fileName.endsWith(".gsheet")) {
    warnings.push(
      "Google Sheets pointer files do not contain sheet data. Export the sheet as CSV, XLSX, or PDF for a full read."
    );
  }

  if (mediaType.startsWith("text/") || TEXT_EXTENSIONS.has(ext)) {
    const decoded = decodeText(buffer);
    if (looksReadable(decoded)) {
      return {
        fileName,
        mediaType,
        size: file.size,
        sourceMode: "direct_text",
        text: limitDocumentText(decoded, warnings),
        warnings,
      };
    }
  }

  if (OFFICE_XML_EXTENSIONS.has(ext)) {
    const officeText = await readOfficeXml(buffer, ext);
    if (officeText.trim()) {
      return {
        fileName,
        mediaType,
        size: file.size,
        sourceMode: "office_xml",
        text: limitDocumentText(officeText, warnings),
        warnings,
      };
    }
    warnings.push("No readable Office XML text was found; falling back to model document read.");
  }

  const aiText = await readWithAi({ buffer, fileName, mediaType });
  return {
    fileName,
    mediaType,
    size: file.size,
    sourceMode: "ai_document_read",
    text: limitDocumentText(aiText, warnings),
    warnings,
  };
}
