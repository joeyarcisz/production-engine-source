// ── Client Portal Types ──────────────────────────────────────────

export const CLIENT_STAGES = [
  { key: "discovery", label: "Discovery" },
  { key: "creative_development", label: "Creative Development" },
  { key: "pre_production", label: "Pre-Production" },
  { key: "shoot", label: "Shoot" },
  { key: "edit", label: "Edit" },
  { key: "color_sound", label: "Color & Sound" },
  { key: "delivery", label: "Delivery" },
  { key: "complete", label: "Complete" },
] as const;

export type ClientStageKey = (typeof CLIENT_STAGES)[number]["key"];

export const STAGE_DESCRIPTIONS: Record<
  string,
  { title: string; description: string }
> = {
  discovery: {
    title: "Discovery",
    description:
      "We're learning about your brand, goals, and vision. This is where we align on what success looks like and define the creative direction for your project.",
  },
  creative_development: {
    title: "Creative Development",
    description:
      "Your creative team is developing the concept, writing treatments, and building mood boards. This is where the story takes shape and the visual approach is defined.",
  },
  pre_production: {
    title: "Pre-Production",
    description:
      "Everything is being locked in for the shoot. Locations are scouted, crew is assembled, schedules are built, and equipment is prepared. This is the planning phase that makes great production possible.",
  },
  shoot: {
    title: "Shoot",
    description:
      "Your production crew is on set bringing the creative vision to life. Each shoot day follows a detailed call sheet with specific scenes, setups, and crew assignments. Footage is being captured and backed up daily.",
  },
  edit: {
    title: "Edit",
    description:
      "The editor is assembling the footage into a cohesive story. Rough cuts, selects, and structure are shaped here. You'll receive review links for each round of revisions.",
  },
  color_sound: {
    title: "Color & Sound",
    description:
      "The final polish. Color grading brings the visual tone to life, while sound design, music, and audio mixing complete the experience. This is where the project goes from good to cinematic.",
  },
  delivery: {
    title: "Delivery",
    description:
      "Final deliverables are being prepared in all required formats and specifications. Files are quality-checked and packaged for handoff.",
  },
  complete: {
    title: "Complete",
    description:
      "Your project is complete and all deliverables have been handed off. Thank you for trusting us with your vision. All project files are archived and available.",
  },
};

export interface PortalMilestone {
  label: string;
  date: string;
  completed: boolean;
}

export interface PortalConfig {
  id: string;
  stage: string;
  description: string | null;
  milestones: PortalMilestone[];
  heroImage: string | null;
}

export interface PortalProject {
  id: string;
  title: string;
  clientName: string | null;
  portalConfig: PortalConfig | null;
  documentsCount: number;
}

export interface ClientSessionResult {
  type: "user";
  /** The workspace the session was issued in. */
  tenantId: string;
  user: { id: string; email: string; name: string; company: string | null };
  projects: string[];
}

export interface CodeSessionResult {
  type: "code";
  /** The workspace the session was issued in. */
  tenantId: string;
  projectId: string;
}

export type PortalSession = ClientSessionResult | CodeSessionResult | null;

// ── Portal Task Types ──

export interface PortalTask {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: "todo" | "in_progress" | "done";
  createdBy: "producer" | "client";
  createdByName: string;
  assignedTo: "producer" | "client";
  priority: "normal" | "urgent";
  dueDate: string | null;
  completedAt: string | null;
  createdAt: string;
}

// ── Portal Asset Types ──

export interface PortalAsset {
  id: string;
  projectId: string;
  stage: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  blobUrl: string;
  uploadedBy: "producer" | "client";
  uploadedByName: string;
  createdAt: string;
}

export const PROJECT_FILE_CATEGORIES = [
  { value: "NDA", label: "NDA" },
  { value: "RELEASE_TALENT", label: "Talent Release" },
  { value: "RELEASE_LOCATION", label: "Location Release" },
  { value: "INSURANCE", label: "Insurance" },
  { value: "CONTRACT", label: "Contract" },
  { value: "OTHER", label: "Other" },
] as const;

export type ProjectFileCategory = (typeof PROJECT_FILE_CATEGORIES)[number]["value"];

export interface ProjectFile {
  id: string;
  projectId: string;
  category: ProjectFileCategory;
  fileName: string;
  fileSize: number;
  fileType: string;
  blobUrl: string;
  uploadedBy: "producer" | "client";
  uploadedByName: string;
  notes: string | null;
  createdAt: string;
}

export const FILE_UPLOAD_ACCEPT = [
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".svg",
  ".mp4",
  ".mov",
  ".avi",
  ".pdf",
  ".pptx",
  ".docx",
  ".xlsx",
  ".zip",
  ".psd",
  ".ai",
  ".indd",
  ".otf",
  ".ttf",
  ".woff",
  ".woff2",
].join(",");

export const ALLOWED_FILE_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/svg+xml", "image/webp",
  "video/mp4", "video/quicktime", "video/x-msvideo",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/postscript", "image/vnd.adobe.photoshop",
  "application/x-indesign",
  "font/otf", "font/ttf", "font/woff", "font/woff2",
];

export const MAX_FILE_SIZE_MB = 500;
export const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024;

// ── Screening Room Types ──

export interface ScreeningDeliverable {
  id: string;
  title: string;
  description: string | null;
  format: string | null;
  duration: string | null;
  status: string;
  blobUrl: string | null;
  externalUrl: string | null;
  thumbnailUrl: string | null;
  downloadableFiles: ScreeningDownload[];
  /** Cuts in the review room; when there is one the portal opens the room. */
  _count?: { versions: number };
}

export interface ScreeningDownload {
  id: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  blobUrl: string;
  formatLabel: string;
  downloadToken: string;
}

// ── Portal Notification Types ──

export interface PortalNotification {
  id: string;
  projectId: string;
  type: "new_task" | "task_completed" | "asset_uploaded" | "file_uploaded" | "file_deleted";
  message: string;
  forAdmin: boolean;
  read: boolean;
  createdAt: string;
}
