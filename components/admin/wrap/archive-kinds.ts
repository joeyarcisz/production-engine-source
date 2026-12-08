import type { ArchiveKind } from "@prisma/client";

/**
 * The one label map for ArchiveKind. Kept in its own plain module (no "use
 * client") so both the client-side archive form and the server-rendered
 * archive page and wrap packet view can import the same object: a "use
 * client" module's exports are replaced by client references when pulled
 * into a Server Component, so a plain data export like this one has to live
 * outside that boundary to be indexed on the server.
 */
export const KIND_LABELS: Record<ArchiveKind, string> = {
  drive: "Drive",
  cloud_backup: "Cloud backup",
  frame_io: "Frame.io",
  google_drive: "Google Drive",
  box: "Box",
  dropbox: "Dropbox",
  other: "Other",
};
