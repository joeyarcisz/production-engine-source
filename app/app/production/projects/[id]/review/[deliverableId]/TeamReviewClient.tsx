"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { uploadPrivateFile } from "@/lib/private-blob-upload-client";
import ReviewRoom from "@/components/review/ReviewRoom";
import { teamTransport } from "@/components/review/transports";
import type { ReviewPayload } from "@/components/review/types";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import {
  REVIEW_FRAME_RATES,
  REVIEW_LINK_STATE_LABELS,
  describeReviewLinkAccess,
  type ReviewLinkState,
} from "@/lib/review-space";
import styles from "./team-review.module.css";
import { REVOKE_FAILED } from "@/app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

interface ReviewLinkRow {
  id: string;
  token: string;
  label: string | null;
  allowComments: boolean;
  allowDownload: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
  hasPassphrase: boolean;
  state: ReviewLinkState;
}

interface CreatedLinkResponse extends ReviewLinkRow {
  access: string;
}

interface VideoMeta {
  durationMs: number;
  width: number;
  height: number;
}

export default function TeamReviewClient({
  projectId,
  deliverableId,
}: {
  projectId: string;
  deliverableId: string;
}) {
  const transport = useMemo(() => teamTransport(projectId, deliverableId), [projectId, deliverableId]);
  const reviewBase = `/api/production/projects/${projectId}/deliverables/${deliverableId}/review`;

  const [reloadKey, setReloadKey] = useState(0);
  const { confirm: confirmDialog, ConfirmDialogEl } = useConfirmDialog();

  // Only the newest version, and only before anyone has decided on it, can be
  // removed (lib/review-space-server.ts, removeNewestVersion).
  const [removable, setRemovable] = useState<{ id: string; versionNumber: number; noteCount: number } | null>(null);
  const [removing, setRemoving] = useState(false);
  const handleLoaded = useCallback((payload: ReviewPayload) => {
    const newest = payload.versions[0];
    setRemovable(
      newest && newest.decision === "PENDING"
        ? { id: newest.id, versionNumber: newest.versionNumber, noteCount: payload.notes[newest.id]?.length ?? 0 }
        : null,
    );
  }, []);

  async function removeNewestVersion() {
    if (!removable || removing) return;
    const notes =
      removable.noteCount === 0
        ? ""
        : removable.noteCount === 1
          ? " Its 1 note goes with it."
          : ` Its ${removable.noteCount} notes go with it.`;
    const ok = await confirmDialog({
      title: `Remove version ${removable.versionNumber}?`,
      message: `The cut is removed from this review and anyone with a review link sees the version before it.${notes} This cannot be undone.`,
      confirmLabel: "Remove version",
      destructive: true,
    });
    if (!ok) return;
    setRemoving(true);
    try {
      const res = await fetch(`${reviewBase}/versions/${removable.id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.ok) {
        toast.success(`Version ${removable.versionNumber} was removed.`);
        setReloadKey((k) => k + 1);
      } else {
        toast.error(json?.error || "The version was not removed. Try again.");
      }
    } catch {
      toast.error("The connection dropped. Check it and try again.");
    } finally {
      setRemoving(false);
    }
  }

  // Upload dialog state
  const uploadDialogRef = useRef<HTMLDialogElement | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadMeta, setUploadMeta] = useState<VideoMeta | null>(null);
  const [frameRate, setFrameRate] = useState<number>(24);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadPending, setUploadPending] = useState<string | null>(null);

  // Add-a-link dialog state
  const linkDialogRef = useRef<HTMLDialogElement | null>(null);
  const [cutUrl, setCutUrl] = useState("");
  const [addingLink, setAddingLink] = useState(false);
  const [addLinkError, setAddLinkError] = useState<string | null>(null);

  // Share dialog state
  const shareDialogRef = useRef<HTMLDialogElement | null>(null);
  const [links, setLinks] = useState<ReviewLinkRow[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [allowComments, setAllowComments] = useState(true);
  const [allowDownload, setAllowDownload] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [turnOffFailure, setTurnOffFailure] = useState<{ id: string; message: string } | null>(null);

  const loadLinks = useCallback(async () => {
    setLinksLoading(true);
    setLinksError(null);
    try {
      const res = await fetch(reviewBase);
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        setLinks(Array.isArray(json.links) ? (json.links as ReviewLinkRow[]) : []);
      } else {
        setLinksError((json && json.error) || "The links could not be loaded.");
      }
    } catch {
      setLinksError("The connection dropped. Check it and try again.");
    } finally {
      setLinksLoading(false);
    }
  }, [reviewBase]);

  function openUploadDialog() {
    setUploadFile(null);
    setUploadMeta(null);
    setFrameRate(24);
    setUploadError(null);
    setUploadPending(null);
    setUploadProgress(0);
    uploadDialogRef.current?.showModal();
  }

  function openLinkDialog() {
    setCutUrl("");
    setAddLinkError(null);
    linkDialogRef.current?.showModal();
  }

  function openShareDialog() {
    setCreateError(null);
    shareDialogRef.current?.showModal();
    void loadLinks();
  }

  function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setUploadError(null);
    setUploadMeta(null);
    if (!file) {
      setUploadFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("That file is over 500 MB. Choose a smaller file or a lower bitrate export.");
      setUploadFile(null);
      e.target.value = "";
      return;
    }
    setUploadFile(file);
    const objectUrl = URL.createObjectURL(file);
    const videoEl = document.createElement("video");
    videoEl.preload = "metadata";
    videoEl.onloadedmetadata = () => {
      setUploadMeta({
        durationMs: Math.round(videoEl.duration * 1000),
        width: videoEl.videoWidth,
        height: videoEl.videoHeight,
      });
      URL.revokeObjectURL(objectUrl);
    };
    videoEl.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };
    videoEl.src = objectUrl;
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError("Choose a video file first.");
      return;
    }
    setUploading(true);
    setUploadError(null);
    setUploadPending(null);
    setUploadProgress(0);

    const baseline = await transport.load();
    const baselineCount = baseline.ok ? baseline.value.versions.length : 0;

    try {
      await uploadPrivateFile(uploadFile, uploadFile.name, {
        handleUploadUrl: `${reviewBase}/versions`,
        clientPayload: JSON.stringify({
          fileName: uploadFile.name,
          contentType: uploadFile.type,
          sizeBytes: uploadFile.size,
          durationMs: uploadMeta?.durationMs ?? null,
          frameRate,
          width: uploadMeta?.width ?? null,
          height: uploadMeta?.height ?? null,
        }),
        onUploadProgress: (event) => setUploadProgress(Math.round(event.percentage)),
      });
    } catch (err) {
      setUploading(false);
      setUploadError(err instanceof Error ? err.message : "The upload did not go through. Please try again.");
      return;
    }

    for (let attempt = 0; attempt < 15; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const check = await transport.load();
      if (check.ok && check.value.versions.length > baselineCount) {
        setUploading(false);
        setUploadFile(null);
        setUploadMeta(null);
        setUploadProgress(0);
        setReloadKey((k) => k + 1);
        uploadDialogRef.current?.close();
        toast.success("Version uploaded.");
        return;
      }
    }

    setUploading(false);
    setUploadPending("The upload finished but the version has not appeared yet. Reload in a moment.");
  }

  async function handleAddLink(e: React.FormEvent) {
    e.preventDefault();
    setAddingLink(true);
    setAddLinkError(null);
    try {
      const res = await fetch(`${reviewBase}/versions/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: cutUrl.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.ok) {
        setCutUrl("");
        setReloadKey((k) => k + 1);
        linkDialogRef.current?.close();
        toast.success("Link added.");
      } else {
        setAddLinkError((json && json.error) || "The link could not be added.");
      }
    } catch {
      setAddLinkError("The connection dropped. Check it and try again.");
    } finally {
      setAddingLink(false);
    }
  }

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch(`${reviewBase}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim() || undefined,
          passphrase: passphrase || undefined,
          allowComments,
          allowDownload,
          expiresAt: expiresAt || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as CreatedLinkResponse | { error?: string } | null;
      if (res.ok && json && "id" in json) {
        setLinks((prev) => [json, ...prev]);
        setLabel("");
        setPassphrase("");
        setAllowComments(true);
        setAllowDownload(false);
        setExpiresAt("");
        toast.success("Draft link created. Publish it when you are ready to share.");
      } else {
        setCreateError((json && "error" in json && json.error) || "The link could not be created.");
      }
    } catch {
      setCreateError("The connection dropped. Check it and try again.");
    } finally {
      setCreating(false);
    }
  }

  async function patchLink(linkId: string, body: Record<string, unknown>, successMessage: string) {
    try {
      const res = await fetch(`${reviewBase}/links/${linkId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as ReviewLinkRow | { error?: string } | null;
      if (res.ok && json && "id" in json) {
        setLinks((prev) => prev.map((l) => (l.id === linkId ? json : l)));
        toast.success(successMessage);
      } else {
        toast.error((json && "error" in json && json.error) || "The link could not be updated.");
      }
    } catch {
      toast.error("The connection dropped. Check it and try again.");
    }
  }

  // Turning a live link off is the revoke, so it asks first and a refusal says
  // the link is still live, in the words every other share revoke uses.
  async function turnOffLink(linkId: string) {
    if (!confirm("Turn off this review link? The URL will stop working immediately.")) {
      return;
    }
    setTurnOffFailure(null);
    try {
      const res = await fetch(`${reviewBase}/links/${linkId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revoke: true }),
      });
      const json = (await res.json().catch(() => null)) as ReviewLinkRow | { error?: string } | null;
      if (res.ok && json && "id" in json) {
        setLinks((prev) => prev.map((l) => (l.id === linkId ? json : l)));
        toast.success("Link was turned off.");
        return;
      }
      setTurnOffFailure({ id: linkId, message: REVOKE_FAILED });
    } catch {
      setTurnOffFailure({ id: linkId, message: REVOKE_FAILED });
    }
  }

  function copyLink(token: string) {
    const url = `${window.location.origin}/review/${token}`;
    void copyText(url).then((ok) =>
      ok ? toast.success("Link copied.") : toast.error("The link could not be copied."),
    );
  }

  function accessSentenceFor(link: ReviewLinkRow): string {
    return describeReviewLinkAccess({
      allowComments: link.allowComments,
      allowDownload: link.allowDownload,
      hasPassphrase: link.hasPassphrase,
      expiresAt: link.expiresAt ? new Date(link.expiresAt) : null,
    });
  }

  const headerSlot = (
    <div className={styles.header}>
      <Link href={`/app/production/projects/${projectId}?tab=media`} className={styles.backLink}>
        Deliverables
      </Link>
      <div className={styles.headerActions}>
        <button type="button" className={styles.button} onClick={openUploadDialog}>
          Upload version
        </button>
        <button type="button" className={styles.button} onClick={openLinkDialog}>
          Add a link
        </button>
        {removable ? (
          <button type="button" className={styles.button} onClick={removeNewestVersion} disabled={removing}>
            {removing ? "Removing..." : `Remove version ${removable.versionNumber}`}
          </button>
        ) : null}
        <button type="button" className={styles.buttonPrimary} onClick={openShareDialog}>
          Share for review
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* No name field here: the server stamps the signed-in member's name. */}
      <div className={styles.roomFrame}>
        <ReviewRoom
          transport={transport}
          can={{ comment: true, decide: true, internalNotes: true }}
          headerSlot={headerSlot}
          reloadKey={reloadKey}
          onLoaded={handleLoaded}
        />
      </div>
      {ConfirmDialogEl}

      <dialog ref={uploadDialogRef} className={styles.dialog}>
        <h2 className={styles.dialogTitle}>Upload version</h2>
        <form onSubmit={handleUploadSubmit}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-upload-file">
              Video file
            </label>
            <input
              id="review-upload-file"
              className={styles.input}
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              onChange={handleFilePick}
              disabled={uploading}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-upload-framerate">
              Frame rate of this cut
            </label>
            <select
              id="review-upload-framerate"
              className={styles.select}
              value={frameRate}
              onChange={(e) => setFrameRate(Number(e.target.value))}
              disabled={uploading}
            >
              {REVIEW_FRAME_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate} fps
                </option>
              ))}
            </select>
          </div>
          {uploading && (
            <div className={styles.progressRow}>
              <progress value={uploadProgress} max={100} />
              <span className={styles.progressText}>{uploadProgress}%</span>
            </div>
          )}
          {uploadError && <p className={styles.error}>{uploadError}</p>}
          {uploadPending && <p className={styles.error}>{uploadPending}</p>}
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.button}
              onClick={() => uploadDialogRef.current?.close()}
              disabled={uploading}
            >
              Close
            </button>
            <button type="submit" className={styles.buttonPrimary} disabled={uploading || !uploadFile}>
              {uploading ? "Uploading..." : "Upload"}
            </button>
          </div>
        </form>
      </dialog>

      <dialog ref={linkDialogRef} className={styles.dialog}>
        <h2 className={styles.dialogTitle}>Add a link</h2>
        <form onSubmit={handleAddLink}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-link-url">
              Vimeo, YouTube or web link
            </label>
            <input
              id="review-link-url"
              className={styles.input}
              type="url"
              value={cutUrl}
              onChange={(e) => setCutUrl(e.target.value)}
              disabled={addingLink}
            />
            <p className={styles.progressText}>Notes on a linked cut have no timecode.</p>
          </div>
          {addLinkError && <p className={styles.error}>{addLinkError}</p>}
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.button}
              onClick={() => linkDialogRef.current?.close()}
              disabled={addingLink}
            >
              Cancel
            </button>
            <button type="submit" className={styles.buttonPrimary} disabled={addingLink || !cutUrl.trim()}>
              {addingLink ? "Adding..." : "Add link"}
            </button>
          </div>
        </form>
      </dialog>

      <dialog ref={shareDialogRef} className={styles.dialog}>
        <h2 className={styles.dialogTitle}>Share for review</h2>

        {linksLoading && <p className={styles.progressText}>Loading links...</p>}
        {linksError && <p className={styles.error}>{linksError}</p>}

        {!linksLoading && !linksError && (
          <div className={styles.linkList}>
            {links.length === 0 && <p className={styles.progressText}>No review links yet.</p>}
            {links.map((link) => (
              <div key={link.id} className={styles.linkRow}>
                <div className={styles.linkRowTop}>
                  <span className={styles.linkLabel}>{link.label || "Untitled link"}</span>
                  <span className={styles.linkMeta}>
                    {REVIEW_LINK_STATE_LABELS[link.state]} · {link.viewCount} view
                    {link.viewCount === 1 ? "" : "s"}
                  </span>
                </div>
                {link.state === "draft" && (
                  <p className={styles.accessSentence}>{accessSentenceFor(link)}</p>
                )}
                <div className={styles.linkActions}>
                  <button type="button" className={styles.smallButton} onClick={() => copyLink(link.token)}>
                    Copy link
                  </button>
                  {link.state === "draft" && (
                    <button
                      type="button"
                      className={styles.smallButton}
                      onClick={() => patchLink(link.id, { publish: true }, "Link is live.")}
                    >
                      Publish
                    </button>
                  )}
                  {link.state === "live" && (
                    <button
                      type="button"
                      className={styles.smallButton}
                      onClick={() => void turnOffLink(link.id)}
                    >
                      Turn off
                    </button>
                  )}
                </div>
                {turnOffFailure?.id === link.id && (
                  <p role="alert" className={styles.error}>
                    {turnOffFailure.message}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        <hr className={styles.divider} />

        <form onSubmit={handleCreateLink}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-link-label">
              Label
            </label>
            <input
              id="review-link-label"
              className={styles.input}
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              disabled={creating}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-link-passphrase">
              Passphrase (optional)
            </label>
            <input
              id="review-link-passphrase"
              className={styles.input}
              type="text"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              disabled={creating}
            />
          </div>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={allowComments}
              onChange={(e) => setAllowComments(e.target.checked)}
              disabled={creating}
            />
            Let reviewers leave notes and approve
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => setAllowDownload(e.target.checked)}
              disabled={creating}
            />
            Let reviewers download the file
          </label>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="review-link-expiry">
              Expires (optional)
            </label>
            <input
              id="review-link-expiry"
              className={styles.input}
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              disabled={creating}
            />
          </div>
          {createError && <p className={styles.error}>{createError}</p>}
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.button}
              onClick={() => shareDialogRef.current?.close()}
              disabled={creating}
            >
              Close
            </button>
            <button type="submit" className={styles.buttonPrimary} disabled={creating}>
              {creating ? "Creating..." : "Create draft link"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
