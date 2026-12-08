export const SHOOT_DAY_CAPTURE_PACK_VERSION = "shoot-day-capture-pack/v1";

export type CapturePackFormat =
  | "json"
  | "routing-csv"
  | "sidecars-jsonl"
  | "post-handoff-md";

export type CaptureShotListWorkflowStatus =
  | "PLANNING"
  | "FIELD_ACTIVE"
  | "WRAPPED"
  | "INGESTED"
  | "IN_POST"
  | "DELIVERED";

export type CaptureShotIngestStatus =
  | "NOT_RECEIVED"
  | "RECEIVED"
  | "INGESTED"
  | "TAGGED"
  | "IN_POST"
  | "DELIVERED"
  | "MISSING_MEDIA";

export interface CaptureShotInput {
  id: string;
  shotNumber: string;
  description: string;
  size?: string | null;
  movement?: string | null;
  angle?: string | null;
  lens?: string | null;
  frameRate?: string | null;
  equipment?: string | null;
  lighting?: string | null;
  notes?: string | null;
  completed?: boolean | null;
  ingestStatus?: CaptureShotIngestStatus | null;
  sourceLabel?: string | null;
  fileCount?: number | null;
  missingMedia?: boolean | null;
  ingestNotes?: string | null;
  ingestedAt?: Date | string | null;
  taggedAt?: Date | string | null;
  deliveredAt?: Date | string | null;
  sortOrder?: number | null;
  estimatedDuration?: number | null;
  location?: {
    id: string;
    name: string;
    address?: string | null;
    city?: string | null;
    state?: string | null;
  } | null;
}

export interface CaptureShotListInput {
  id: string;
  projectId: string;
  title: string;
  sceneNumber?: string | null;
  description?: string | null;
  workflowStatus?: CaptureShotListWorkflowStatus | null;
  workflowUpdatedAt?: Date | string | null;
  project: {
    id?: string;
    title: string;
    clientName?: string | null;
  };
  scheduleDay?: {
    id: string;
    date: Date | string;
    locationName?: string | null;
    locationAddress?: string | null;
  } | null;
  shots: CaptureShotInput[];
}

export interface CaptureRouting {
  lane: string;
  sourceHint: string;
  ingestFolder: string;
  destinationTags: string[];
  fieldTags: string[];
  reviewFolder: string;
  taggedAssetsFolder: string;
  deliveryFolder: string;
  sidecarPath: string;
}

export interface CaptureShotLogEntry {
  shotId: string;
  shotNumber: string;
  description: string;
  status: "captured" | "open";
  sortOrder: number;
  size: string | null;
  movement: string | null;
  angle: string | null;
  lens: string | null;
  frameRate: string | null;
  equipment: string | null;
  lighting: string | null;
  notes: string | null;
  locationName: string | null;
  ingestStatus: CaptureShotIngestStatus;
  sourceLabel: string | null;
  fileCount: number | null;
  missingMedia: boolean;
  ingestNotes: string | null;
  ingestedAt: string | null;
  taggedAt: string | null;
  deliveredAt: string | null;
  routing: CaptureRouting;
}

export interface ShootDayCapturePack {
  version: typeof SHOOT_DAY_CAPTURE_PACK_VERSION;
  generatedAt: string;
  project: {
    id: string;
    title: string;
    clientName: string | null;
  };
  shotList: {
    id: string;
    title: string;
    sceneNumber: string | null;
    description: string | null;
    scheduleDayId: string | null;
    shootDate: string | null;
    locationName: string | null;
    workflowStatus: CaptureShotListWorkflowStatus;
    workflowUpdatedAt: string | null;
  };
  counts: {
    total: number;
    captured: number;
    open: number;
    ingest: {
      received: number;
      ingested: number;
      tagged: number;
      missingMedia: number;
      capturedNotIngested: number;
      ingestedNotTagged: number;
    };
  };
  workflow: {
    ingestRoot: string;
    reviewSelectsRoot: string;
    taggedAssetsRoot: string;
    deliverablesRoot: string;
    sidecarsRoot: string;
    fieldReferenceRoot: string;
  };
  shots: CaptureShotLogEntry[];
  routingCsv: string;
  sidecarJsonl: string;
  postHandoffMarkdown: string;
}

const LANE_RULES: Array<{ lane: string; keywords: RegExp[] }> = [
  {
    lane: "on_water_performance",
    keywords: [
      /\bon[-\s]?water\b/,
      /\brunning\b/,
      /\bchase\b/,
      /\bwake\b/,
      /\bwave\b/,
      /\bsurf\b/,
      /\brider\b/,
      /\b(running|chase|wake|wave|surf|boat)\s+pass\b/,
      /\bdrone\b/,
      /\baerial\b/,
    ],
  },
  {
    lane: "technical_proof",
    keywords: [
      /\bfeature\b/,
      /\bhelm\b/,
      /\bscreen\b/,
      /\bcontrol\b/,
      /\btaps\b/,
      /\bgo system\b/,
      /\baudio\b/,
      /\bstorage\b/,
      /\btower\b/,
      /\bsetup\b/,
    ],
  },
  {
    lane: "product_identity",
    keywords: [
      /\bbeauty\b/,
      /\bhero\b/,
      /\bmodel\b/,
      /\bprofile\b/,
      /\bexterior\b/,
      /\blogo\b/,
      /\bbadge\b/,
      /\bdetail\b/,
      /\bthumbnail\b/,
    ],
  },
  {
    lane: "interview_dialogue",
    keywords: [
      /\binterview\b/,
      /\bpresenter\b/,
      /\bvoice[-\s]?over\b/,
      /\bvo\b/,
      /\bread\b/,
      /\bdialogue\b/,
      /\btestimonial\b/,
    ],
  },
  {
    lane: "social_support",
    keywords: [/\bsocial\b/, /\breel\b/, /\bstory\b/, /\bvertical\b/, /\bhook\b/],
  },
  {
    lane: "bts_handoff",
    keywords: [
      /\bbts\b/,
      /\bbehind[-\s]?the[-\s]?scenes\b/,
      /\bhandoff\b/,
      /\breference\b/,
      /\binternal\b/,
    ],
  },
];

const LANE_DESTINATIONS: Record<string, string[]> = {
  bts_handoff: ["internal_reference"],
  general_coverage: ["editorial_review"],
  interview_dialogue: ["edit_selects", "transcript_reference"],
  on_water_performance: ["edit_selects", "social_source", "web_loop"],
  product_identity: ["edit_selects", "web_asset", "thumbnail_source"],
  social_support: ["social_source", "paid_variant"],
  technical_proof: ["edit_selects", "feature_explainer", "sales_answer"],
};

function nullable(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function nullableCount(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toIsoDateTime(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function normalizeWorkflowStatus(
  status: CaptureShotListWorkflowStatus | null | undefined,
): CaptureShotListWorkflowStatus {
  return status ?? "PLANNING";
}

function normalizeIngestStatus(
  status: CaptureShotIngestStatus | null | undefined,
): CaptureShotIngestStatus {
  return status ?? "NOT_RECEIVED";
}

export function slugifyCaptureValue(value: string, fallback = "item"): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || fallback;
}

function textForShot(shot: CaptureShotInput): string {
  return [
    shot.shotNumber,
    shot.description,
    shot.size,
    shot.movement,
    shot.angle,
    shot.lens,
    shot.frameRate,
    shot.equipment,
    shot.lighting,
    shot.notes,
    shot.location?.name,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function inferSourceHint(text: string): string {
  if (/\b(drone|aerial|dji|mavic)\b/.test(text)) return "DRONE";
  if (/\b(still|stills|photo|framegrab|frame grab|thumbnail)\b/.test(text)) {
    return "STILLS_FRAMEGRABS";
  }
  if (/\b(b[-\s]?cam|camera b|card b)\b/.test(text)) return "B_CAM";
  if (/\b(a[-\s]?cam|camera a|card a)\b/.test(text)) return "A_CAM";
  return "CAMERA_CARD";
}

function inferLane(text: string): string {
  for (const rule of LANE_RULES) {
    if (rule.keywords.some((keyword) => keyword.test(text))) return rule.lane;
  }
  return "general_coverage";
}

function inferDestinationTags(text: string, lane: string): string[] {
  const destinations = new Set(LANE_DESTINATIONS[lane] ?? LANE_DESTINATIONS.general_coverage);
  if (/\b(web|site|hero|model page|landing)\b/.test(text)) destinations.add("web_asset");
  if (/\b(social|reel|story|vertical|paid)\b/.test(text)) destinations.add("social_source");
  if (/\b(dealer|sales|faq|answer)\b/.test(text)) destinations.add("sales_answer");
  if (/\b(client|review|approval)\b/.test(text)) destinations.add("client_review");
  if (/\b(internal|bts|handoff|reference)\b/.test(text)) destinations.add("internal_reference");
  return [...destinations].sort();
}

function buildFieldTags(shot: CaptureShotInput, lane: string, sourceHint: string): string[] {
  const tags = new Set([lane, sourceHint.toLowerCase()]);
  if (shot.size) tags.add(`size:${shot.size}`);
  if (shot.movement) tags.add(`movement:${slugifyCaptureValue(shot.movement)}`);
  if (shot.angle) tags.add(`angle:${slugifyCaptureValue(shot.angle)}`);
  if (shot.lens) tags.add(`lens:${slugifyCaptureValue(shot.lens)}`);
  if (shot.frameRate) tags.add(`frame_rate:${slugifyCaptureValue(shot.frameRate)}`);
  if (shot.equipment) tags.add(`equipment:${slugifyCaptureValue(shot.equipment)}`);
  if (shot.lighting) tags.add(`lighting:${slugifyCaptureValue(shot.lighting)}`);
  if (shot.location?.name) tags.add(`location:${slugifyCaptureValue(shot.location.name)}`);
  return [...tags].sort();
}

export function deriveCaptureRouting(shot: CaptureShotInput): CaptureRouting {
  const text = textForShot(shot);
  const sourceHint = inferSourceHint(text);
  const lane = inferLane(text);
  const destinationTags = inferDestinationTags(text, lane);
  const fieldTags = buildFieldTags(shot, lane, sourceHint);
  const shotSlug = slugifyCaptureValue(
    `${shot.shotNumber}_${shot.description}`,
    `shot_${shot.id}`,
  );
  const primaryDestination = destinationTags[0] ?? "editorial_review";

  return {
    lane,
    sourceHint,
    ingestFolder: `01_INGEST/${sourceHint}/${lane}/${shotSlug}`,
    destinationTags,
    fieldTags,
    reviewFolder: `02_REVIEW_SELECTS/${lane}/${shotSlug}`,
    taggedAssetsFolder: `03_TAGGED_ASSETS/${lane}/${shotSlug}`,
    deliveryFolder: `04_DELIVERABLES/${primaryDestination}/${shotSlug}`,
    sidecarPath: `05_MANIFESTS/sidecars/${shotSlug}.capture.json`,
  };
}

function escapeCsv(value: unknown): string {
  let text = Array.isArray(value)
    ? value.join("|")
    : value == null
    ? ""
    : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function captureRowsToCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const fields = Object.keys(rows[0]);
  const body = rows.map((row) => fields.map((field) => escapeCsv(row[field])).join(","));
  return [fields.join(","), ...body].join("\n") + "\n";
}

function toIsoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function markdownCell(value: unknown): string {
  return String(value ?? "")
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");
}

function markdownTableRow(values: unknown[]): string {
  return `| ${values.map(markdownCell).join(" | ")} |`;
}

function buildPostHandoffMarkdown(pack: Omit<ShootDayCapturePack, "postHandoffMarkdown">): string {
  const capturedShots = pack.shots.filter((shot) => shot.status === "captured");
  const openShots = pack.shots.filter((shot) => shot.status === "open");
  const lines = [
    `# ${pack.project.title} - ${pack.shotList.title} Post Handoff`,
    "",
    `Generated: ${pack.generatedAt}`,
    `Client: ${pack.project.clientName ?? "Unassigned"}`,
    `Shoot date: ${pack.shotList.shootDate ?? "Unassigned"}`,
    `Location: ${pack.shotList.locationName ?? "Unassigned"}`,
    `Workflow: ${pack.shotList.workflowStatus}`,
    `Captured: ${pack.counts.captured} / ${pack.counts.total}`,
    `Ingested: ${pack.counts.ingest.ingested} / ${pack.counts.captured}`,
    `Missing media: ${pack.counts.ingest.missingMedia}`,
    "",
    "## Folder Map",
    "",
    `- Ingest: \`${pack.workflow.ingestRoot}\``,
    `- Review selects: \`${pack.workflow.reviewSelectsRoot}\``,
    `- Tagged assets: \`${pack.workflow.taggedAssetsRoot}\``,
    `- Deliverables: \`${pack.workflow.deliverablesRoot}\``,
    `- Sidecars: \`${pack.workflow.sidecarsRoot}\``,
    "",
    "## Captured Shot Handoff",
    "",
  ];

  if (capturedShots.length === 0) {
    lines.push("No captured shots yet.", "");
  } else {
    lines.push(
      "| Shot | Description | Capture | Ingest Status | Source/Card | Files | Missing | Lane | Ingest Folder | Review | Tagged Assets | Delivery Folder | Delivery Tags | Field Notes | Ingest Notes |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    capturedShots.forEach((shot) => {
      lines.push(
        markdownTableRow([
          shot.shotNumber,
          shot.description,
          shot.status,
          shot.ingestStatus,
          shot.sourceLabel ?? shot.routing.sourceHint,
          shot.fileCount ?? "",
          shot.missingMedia ? "yes" : "",
          shot.routing.lane,
          shot.routing.ingestFolder,
          shot.routing.reviewFolder,
          shot.routing.taggedAssetsFolder,
          shot.routing.deliveryFolder,
          shot.routing.destinationTags.join(", "),
          shot.notes,
          shot.ingestNotes,
        ]),
      );
    });
    lines.push("");
  }

  lines.push("## Open Shots", "");
  if (openShots.length === 0) {
    lines.push("No open shots remain.", "");
  } else {
    lines.push("| Shot | Description | Notes |", "| --- | --- | --- |");
    openShots.forEach((shot) => {
      lines.push(markdownTableRow([shot.shotNumber, shot.description, shot.notes]));
    });
    lines.push("");
  }

  lines.push("## Post Instructions", "");
  lines.push("- Ingest captured media into the matching `01_INGEST` folders.");
  lines.push("- Place editor selects in the matching `02_REVIEW_SELECTS` folders.");
  lines.push("- Apply destination tags from the captured-shot table during review.");
  lines.push("- Write metadata sidecars to `05_MANIFESTS/sidecars`.");
  lines.push("- Resolve missing-media rows before tagging or delivery.");
  lines.push("- Keep open shots out of delivery until they are captured or explicitly waived.");
  lines.push("");

  return lines.join("\n");
}

export function buildShootDayCapturePack(
  input: CaptureShotListInput,
  options: { generatedAt?: string } = {},
): ShootDayCapturePack {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const shots = input.shots
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((shot, index): CaptureShotLogEntry => {
      const routing = deriveCaptureRouting(shot);
      const ingestStatus = normalizeIngestStatus(shot.ingestStatus);
      return {
        shotId: shot.id,
        shotNumber: shot.shotNumber,
        description: shot.description,
        status: shot.completed ? "captured" : "open",
        sortOrder: shot.sortOrder ?? index,
        size: nullable(shot.size),
        movement: nullable(shot.movement),
        angle: nullable(shot.angle),
        lens: nullable(shot.lens),
        frameRate: nullable(shot.frameRate),
        equipment: nullable(shot.equipment),
        lighting: nullable(shot.lighting),
        notes: nullable(shot.notes),
        locationName: nullable(shot.location?.name),
        ingestStatus,
        sourceLabel: nullable(shot.sourceLabel),
        fileCount: nullableCount(shot.fileCount),
        missingMedia: Boolean(shot.missingMedia || ingestStatus === "MISSING_MEDIA"),
        ingestNotes: nullable(shot.ingestNotes),
        ingestedAt: toIsoDateTime(shot.ingestedAt),
        taggedAt: toIsoDateTime(shot.taggedAt),
        deliveredAt: toIsoDateTime(shot.deliveredAt),
        routing,
      };
    });

  const receivedStatuses = new Set<CaptureShotIngestStatus>([
    "RECEIVED",
    "INGESTED",
    "TAGGED",
    "IN_POST",
    "DELIVERED",
  ]);
  const ingestedStatuses = new Set<CaptureShotIngestStatus>([
    "INGESTED",
    "TAGGED",
    "IN_POST",
    "DELIVERED",
  ]);
  const taggedStatuses = new Set<CaptureShotIngestStatus>(["TAGGED", "IN_POST", "DELIVERED"]);

  const routingRows = shots.map((shot) => ({
    shot_id: shot.shotId,
    shot_number: shot.shotNumber,
    status: shot.status,
    ingest_status: shot.ingestStatus,
    source_label: shot.sourceLabel,
    file_count: shot.fileCount,
    missing_media: shot.missingMedia,
    ingest_notes: shot.ingestNotes,
    lane: shot.routing.lane,
    source_hint: shot.routing.sourceHint,
    ingest_folder: shot.routing.ingestFolder,
    sidecar_path: shot.routing.sidecarPath,
    destination_tags: shot.routing.destinationTags,
    field_tags: shot.routing.fieldTags,
    size: shot.size,
    movement: shot.movement,
    angle: shot.angle,
    lens: shot.lens,
    frame_rate: shot.frameRate,
    equipment: shot.equipment,
    lighting: shot.lighting,
    location_name: shot.locationName,
    description: shot.description,
    notes: shot.notes,
  }));

  const sidecarLines = shots.map((shot) =>
    JSON.stringify({
      version: SHOOT_DAY_CAPTURE_PACK_VERSION,
      generated_at: generatedAt,
      sidecar_for: shot.routing.ingestFolder,
      shot_id: shot.shotId,
      shot_number: shot.shotNumber,
      shot_status: shot.status,
      sort_order: shot.sortOrder,
      project_id: input.projectId,
      project_title: input.project.title,
      client_name: input.project.clientName ?? null,
      shot_list_id: input.id,
      shot_list_title: input.title,
      shot_list_workflow_status: normalizeWorkflowStatus(input.workflowStatus),
      lane: shot.routing.lane,
      source_hint: shot.routing.sourceHint,
      source_label: shot.sourceLabel,
      file_count: shot.fileCount,
      ingest_status: shot.ingestStatus,
      missing_media: shot.missingMedia,
      ingest_notes: shot.ingestNotes,
      ingested_at: shot.ingestedAt,
      tagged_at: shot.taggedAt,
      delivered_at: shot.deliveredAt,
      ingest_folder: shot.routing.ingestFolder,
      review_folder: shot.routing.reviewFolder,
      tagged_assets_folder: shot.routing.taggedAssetsFolder,
      delivery_folder: shot.routing.deliveryFolder,
      sidecar_path: shot.routing.sidecarPath,
      destination_tags: shot.routing.destinationTags,
      field_tags: shot.routing.fieldTags,
      size: shot.size,
      movement: shot.movement,
      angle: shot.angle,
      lens: shot.lens,
      frame_rate: shot.frameRate,
      equipment: shot.equipment,
      lighting: shot.lighting,
      location_name: shot.locationName,
      description: shot.description,
      notes: shot.notes,
    }),
  );

  const captured = shots.filter((shot) => shot.status === "captured").length;
  const ingestCounts = {
    received: shots.filter(
      (shot) => receivedStatuses.has(shot.ingestStatus) || (shot.fileCount ?? 0) > 0,
    ).length,
    ingested: shots.filter((shot) => ingestedStatuses.has(shot.ingestStatus)).length,
    tagged: shots.filter((shot) => taggedStatuses.has(shot.ingestStatus)).length,
    missingMedia: shots.filter((shot) => shot.missingMedia).length,
    capturedNotIngested: shots.filter(
      (shot) => shot.status === "captured" && !ingestedStatuses.has(shot.ingestStatus),
    ).length,
    ingestedNotTagged: shots.filter(
      (shot) =>
        ingestedStatuses.has(shot.ingestStatus) && !taggedStatuses.has(shot.ingestStatus),
    ).length,
  };

  const packWithoutMarkdown: Omit<ShootDayCapturePack, "postHandoffMarkdown"> = {
    version: SHOOT_DAY_CAPTURE_PACK_VERSION,
    generatedAt,
    project: {
      id: input.projectId,
      title: input.project.title,
      clientName: input.project.clientName ?? null,
    },
    shotList: {
      id: input.id,
      title: input.title,
      sceneNumber: input.sceneNumber ?? null,
      description: input.description ?? null,
      scheduleDayId: input.scheduleDay?.id ?? null,
      shootDate: toIsoDate(input.scheduleDay?.date),
      locationName: input.scheduleDay?.locationName ?? null,
      workflowStatus: normalizeWorkflowStatus(input.workflowStatus),
      workflowUpdatedAt: toIsoDateTime(input.workflowUpdatedAt),
    },
    counts: {
      total: shots.length,
      captured,
      open: shots.length - captured,
      ingest: ingestCounts,
    },
    workflow: {
      ingestRoot: "01_INGEST",
      reviewSelectsRoot: "02_REVIEW_SELECTS",
      taggedAssetsRoot: "03_TAGGED_ASSETS",
      deliverablesRoot: "04_DELIVERABLES",
      sidecarsRoot: "05_MANIFESTS/sidecars",
      fieldReferenceRoot: "06_FIELD_REFERENCE",
    },
    shots,
    routingCsv: captureRowsToCsv(routingRows),
    sidecarJsonl: sidecarLines.join("\n") + (sidecarLines.length > 0 ? "\n" : ""),
  };

  return {
    ...packWithoutMarkdown,
    postHandoffMarkdown: buildPostHandoffMarkdown(packWithoutMarkdown),
  };
}

export function capturePackFilenameBase(pack: ShootDayCapturePack): string {
  return slugifyCaptureValue(`${pack.project.title}_${pack.shotList.title}_capture_pack`);
}
