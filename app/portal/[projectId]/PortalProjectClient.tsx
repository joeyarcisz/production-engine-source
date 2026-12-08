"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { uploadLinkedFile, uploadPrivateFile } from "@/lib/private-blob-upload-client";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { BrandMark } from "@/components/shared/BrandMark";
import { ReviewRoom } from "@/components/review/ReviewRoom";
import { portalTransport } from "@/components/review/transports";
import type { WorkspaceBrand } from "@/lib/tenant-branding";
import {
  CLIENT_STAGES,
  FILE_UPLOAD_ACCEPT,
  STAGE_DESCRIPTIONS,
  PROJECT_FILE_CATEGORIES,
  type PortalMilestone,
  type PortalTask,
  type PortalAsset,
  type ProjectFile,
  type ScreeningDeliverable,
} from "@/lib/portal-types";
import { INVOICE_STATUS_META } from "@/lib/invoice-display";
import {
  stageAssetCount,
  waitForStageAssets,
  waitForRows,
  assetWaitPendingMessage,
} from "@/lib/portal-asset-upload-wait";

interface ProjectData {
  id: string;
  title: string;
  clientName: string | null;
  portalConfig: {
    stage: string;
    description: string | null;
    milestones: PortalMilestone[];
    heroImage: string | null;
  };
  documentsCount: number;
  assetsCount: number;
  tasksForClientCount: number;
  screeningCount: number;
  unreadNotifications: number;
  /** The production's wall-clock zone, resolved server-side. */
  timeZone: string;
}

/**
 * A date on the client portal.
 *
 * The bare `new Date(x).toLocaleDateString()` these replaced rendered in the
 * READER's browser zone. A due date belongs to the production's calendar: a
 * client in London and the producer in the workspace's own zone were reading
 * different days off the same task.
 */
function portalDate(value: string, timeZone: string): string {
  return new Date(value).toLocaleDateString("en-US", { timeZone });
}

interface PortalInvoice {
  id: string;
  number: string;
  status: "sent" | "paid" | "overdue";
  currency: string;
  totalCents: number;
  paidCents: number;
  dueCents: number;
  dueAt: string | null;
  isDeposit: boolean;
  memo: string | null;
  payUrl: string | null;
  clientMessage: string | null;
}

function portalMoney(cents: number, currency: string): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function PortalProjectClient({
  projectId,
  brand,
}: {
  projectId: string;
  brand: WorkspaceBrand;
}) {
  const router = useRouter();
  const [project, setProject] = useState<ProjectData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Bumped by Try again, so the effect re-runs the load it already knows. */
  const [reloadKey, setReloadKey] = useState(0);
  const [userName, setUserName] = useState("");
  const [view, setView] = useState<"overview" | "tasks" | "assets" | "files" | "screening">("overview");
  const [tasks, setTasks] = useState<{ fromGlm: PortalTask[]; clientRequests: PortalTask[] }>({ fromGlm: [], clientRequests: [] });
  const [assets, setAssets] = useState<Record<string, PortalAsset[]>>({});
  const [newRequestTitle, setNewRequestTitle] = useState("");
  const [newRequestDesc, setNewRequestDesc] = useState("");
  const [showNewRequest, setShowNewRequest] = useState(false);
  const [uploadingStage, setUploadingStage] = useState<string | null>(null);
  const [assetUploadPending, setAssetUploadPending] = useState<string | null>(
    null,
  );
  const [expandedStage, setExpandedStage] = useState<string | null>(null);
  const [deliverables, setDeliverables] = useState<ScreeningDeliverable[]>([]);
  const [activeDeliverable, setActiveDeliverable] = useState<ScreeningDeliverable | null>(null);
  const [screeningLoadFailed, setScreeningLoadFailed] = useState(false);
  // The room only opens once a cut exists, but the transport is memoized
  // unconditionally (rules of hooks) and simply goes unused otherwise.
  const activeDeliverableId = activeDeliverable?.id ?? null;
  const activeReviewTransport = useMemo(
    () => (activeDeliverableId ? portalTransport(projectId, activeDeliverableId) : null),
    [projectId, activeDeliverableId],
  );
  const [projectFiles, setProjectFiles] = useState<ProjectFile[]>([]);
  // null until the first load answers; the card says so rather than "none".
  const [invoices, setInvoices] = useState<PortalInvoice[] | null>(null);
  const [invoicesFailed, setInvoicesFailed] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [filesLoadFailed, setFilesLoadFailed] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [fileUploadPending, setFileUploadPending] = useState<string | null>(
    null,
  );
  const [fileCategory, setFileCategory] = useState<string>("OTHER");
  const [fileNotes, setFileNotes] = useState("");
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  /*
   * The only exit from "Loading project..." was success.
   *
   * `!projectRes.ok` redirects, so a refused session was handled. A THROWN
   * fetch was not, and neither was a 200 whose body is not JSON, which is
   * what a proxy or gateway error page looks like to `.json()`. Either one
   * rejected this function, `setLoading(false)` never ran, and the client sat
   * on a black screen with a spinner for as long as they were willing to wait.
   * Reproduced by returning `<html>504 Gateway Time-out</html>` with a 200
   * from /api/portal/me: both requests logged 200 OK, the project data was
   * already in the browser, and the page never rendered it.
   *
   * The client is on the other side of the glass from the production team.
   * An honest failure they can retry is the whole difference between "the
   * connection dropped" and "my producer sent me a broken link".
   *
   * The greeting keeps its own catch, and keeps being silent. The comment
   * below was right that the page renders correctly without a name; it just
   * has to be true when the greeting FAILS, not only when it 404s.
   */
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [meRes, projectRes, invoicesRes] = await Promise.all([
          fetch("/api/portal/me"),
          fetch(`/api/portal/projects/${projectId}`),
          fetch(`/api/portal/projects/${projectId}/invoices`),
        ]);
        if (cancelled) return;

        if (!projectRes.ok) {
          router.push("/portal");
          return;
        }

        // failure-honesty: silent because the name is a greeting, the page
        // renders correctly without it, and the project load above already
        // redirects when the session is the problem.
        if (meRes.ok) {
          try {
            const meData = await meRes.json();
            if (!cancelled) setUserName(meData.user?.name || "");
          } catch {
            // A greeting must never be able to take the project down with it.
          }
        }

        // Money is the one thing on this page a client will act on with a
        // card in hand, so a failed load says it failed instead of reading as
        // "nothing owed". A body that is not JSON counts as a failed load,
        // and must not take the project down with it.
        if (invoicesRes.ok) {
          try {
            const data = (await invoicesRes.json()) as { invoices: PortalInvoice[] };
            if (!cancelled) setInvoices(data.invoices);
          } catch {
            if (!cancelled) setInvoicesFailed(true);
          }
        } else if (!cancelled) {
          setInvoicesFailed(true);
        }

        const data = await projectRes.json();
        if (cancelled) return;
        setProject(data);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [projectId, router, reloadKey]);

  /**
   * Six writes on this page could be refused without the client learning
   * anything, and this is the only channel they have to the production team.
   * A request nobody hears, an approval nobody records, a task the producer
   * still sees as open: each of those looks identical to a completed action
   * from the client's side of the glass.
   *
   * alert() rather than a banner because that is already how this page
   * reports a failed upload and a failed file delete, and it is blocking,
   * which is what an unheard approval deserves.
   *
   * The sentence carries no server text. Nothing about why the API refused
   * belongs on a page the client's whole company can read; the same reasoning
   * is written out above loadProjectFiles.
   */
  function reportWriteFailed(sentence: string) {
    alert(sentence);
  }

  async function handleLogout() {
    const res = await fetch("/api/portal/logout", { method: "POST" });
    if (!res.ok) {
      // Pushing to the login page regardless is the dangerous version: the
      // session cookie is still live, so the client walks away from a shared
      // machine believing they signed out and the next person is one Back
      // press from their project.
      reportWriteFailed(
        "You are still signed in. The sign out did not go through, so close this browser window if you are on a shared computer, or try again.",
      );
      return;
    }
    router.push("/portal/login");
  }

  async function loadTasks() {
    const res = await fetch(`/api/portal/projects/${projectId}/tasks`);
    if (res.ok) setTasks(await res.json());
  }

  async function loadAssets() {
    const res = await fetch(`/api/portal/projects/${projectId}/assets`);
    if (res.ok) setAssets(await res.json());
  }

  async function createRequest() {
    if (!newRequestTitle.trim()) return;
    const res = await fetch(`/api/portal/projects/${projectId}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newRequestTitle.trim(), description: newRequestDesc.trim() || null }),
    });
    if (!res.ok) {
      // Leaves the form open holding what they wrote. Clearing it would take
      // the only copy of a request that never arrived.
      reportWriteFailed(
        "Your request was not sent and the production team has not seen it. What you typed is still here, so try again in a moment.",
      );
      return;
    }
    setNewRequestTitle("");
    setNewRequestDesc("");
    setShowNewRequest(false);
    loadTasks();
  }

  async function completeTask(taskId: string) {
    const res = await fetch(`/api/portal/projects/${projectId}/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "done" }),
    });
    if (!res.ok) {
      reportWriteFailed(
        "That task was not marked done. The production team still sees it as open.",
      );
      return;
    }
    loadTasks();
  }

  async function handleFileUpload(stage: string, files: FileList) {
    setUploadingStage(stage);
    setAssetUploadPending(null);
    const fileList = Array.from(files);
    const fetchStageAssets = async () => {
      const res = await fetch(`/api/portal/projects/${projectId}/assets`);
      return res.ok ? ((await res.json()) as Record<string, PortalAsset[]>) : null;
    };
    try {
      const baseline = await fetchStageAssets().catch(() => {
        // failure-honesty: silent because the count falls back to the list
        // already on screen, and the poll after the upload reports its own outcome
        return null;
      });
      const baselineCount = stageAssetCount(baseline ?? assets, stage);
      for (const file of fileList) {
        await uploadLinkedFile(file, file.name, {
          handleUploadUrl: `/api/portal/projects/${projectId}/assets/upload`,
          clientPayload: JSON.stringify({ stage, fileSize: file.size }),
        });
      }
      const arrived = await waitForStageAssets({
        fetchAssets: fetchStageAssets,
        stage,
        baselineCount,
        added: fileList.length,
      });
      if (arrived != null) {
        setAssets(arrived);
      } else {
        loadAssets();
        setAssetUploadPending(assetWaitPendingMessage(fileList.length));
      }
    } catch {
      alert(
        "The upload did not go through. Check the file type and size, then try again.",
      );
    } finally {
      setUploadingStage(null);
    }
  }

  async function deleteAsset(assetId: string) {
    if (!await confirm({ message: "Delete this file?", destructive: true })) return;
    // The response was never bound at all: loadAssets() ran either way, so a
    // refused delete drew the row straight back and read as a mis-click on a
    // file that is in fact still shared. Same wording as handleDeleteFile,
    // because it is the same action on the client's side.
    const res = await fetch(`/api/portal/projects/${projectId}/assets/${assetId}`, { method: "DELETE" });
    if (!res.ok) {
      reportWriteFailed(
        "The file could not be deleted. It is still shared with the production team. Try again in a moment.",
      );
      return;
    }
    loadAssets();
  }

  function markNotificationsRead() {
    fetch(`/api/portal/projects/${projectId}/notifications`, { method: "PATCH" });
  }

  async function loadScreening() {
    const res = await fetch(`/api/portal/projects/${projectId}/screening`);
    if (res.ok) {
      setScreeningLoadFailed(false);
      const data = await res.json();
      setDeliverables(data);
      if (data.length > 0 && !activeDeliverable) {
        setActiveDeliverable(data[0]);
      } else if (activeDeliverable) {
        // Re-point the open cut at its fresh row, so a decision the client
        // just made shows on the page they are looking at, not after a reload.
        const fresh = (data as ScreeningDeliverable[]).find((d) => d.id === activeDeliverable.id);
        if (fresh) setActiveDeliverable(fresh);
      }
    } else {
      // Without this the client reads "Nothing is ready to watch yet." on a
      // failed load, which is the one sentence they must not be told wrongly.
      setScreeningLoadFailed(true);
    }
  }

  // A failed load used to show the client "No files yet.", which reads as
  // their documents having been removed from the project. Nothing about the
  // server's reason for failing belongs on a client-facing page, so the
  // notice carries no API text: the plain sentence and a retry only.
  async function loadProjectFiles() {
    setLoadingFiles(true);
    setFilesLoadFailed(false);
    try {
      const res = await fetch(`/api/portal/projects/${projectId}/files`);
      if (!res.ok) throw new Error("files request failed");
      const data = await res.json();
      setProjectFiles(Array.isArray(data) ? data : []);
    } catch {
      setFilesLoadFailed(true);
    } finally {
      setLoadingFiles(false);
    }
  }

  async function handleFileUploadSubmit(fileList: FileList) {
    setUploadingFile(true);
    setFileUploadPending(null);
    const files = Array.from(fileList);
    const fetchFiles = async (): Promise<ProjectFile[] | null> => {
      const res = await fetch(`/api/portal/projects/${projectId}/files`);
      if (!res.ok) return null;
      const data = await res.json();
      return Array.isArray(data) ? (data as ProjectFile[]) : null;
    };
    try {
      const baseline = await fetchFiles().catch(() => {
        // failure-honesty: silent because the count falls back to the list
        // already on screen, and the poll after the upload reports its own outcome
        return null;
      });
      const baselineCount = (baseline ?? projectFiles).length;
      for (const file of files) {
        // Private, per the SEC P0-2 fix on the server. Reads go through
        // /api/portal/projects/[projectId]/files/[fileId]/content (portal)
        // or the admin counterpart.
        await uploadPrivateFile(file, file.name, {
          handleUploadUrl: `/api/portal/projects/${projectId}/files/upload`,
          clientPayload: JSON.stringify({
            category: fileCategory,
            notes: fileNotes || null,
            fileSize: file.size,
          }),
        });
      }
      const arrived = await waitForRows({
        fetchRows: fetchFiles,
        countRows: (rows) => rows.length,
        target: baselineCount + files.length,
      });
      if (arrived != null) {
        setProjectFiles(arrived);
        setFilesLoadFailed(false);
      } else {
        loadProjectFiles();
        setFileUploadPending(assetWaitPendingMessage(files.length));
      }
      setFileCategory("OTHER");
      setFileNotes("");
    } catch {
      alert(
        "The upload did not go through. Check the file type and size, then try again.",
      );
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleDeleteFile(fileId: string) {
    if (!await confirm({ message: "Delete this file?", destructive: true })) return;
    try {
      const res = await fetch(`/api/portal/projects/${projectId}/files/${fileId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("delete request failed");
      setProjectFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch {
      // The client confirmed a delete and the row stayed put, with nothing
      // said: it reads as a mis-click on a file that is in fact still shared
      // with the production. This portal has no toast host, and alert() is
      // already how the page reports a failed upload.
      alert(
        "The file could not be deleted. It is still shared with the production team. Try again in a moment.",
      );
    }
  }

  if (loadFailed) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <p className="text-white text-sm">
            This project could not be loaded.
          </p>
          <p className="text-muted text-xs mt-2">
            The connection to the production team was interrupted. Nothing you
            have sent has been lost.
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadFailed(false);
              setLoading(true);
              setReloadKey((n) => n + 1);
            }}
            className="mt-5 border border-[#1a1a1a] bg-[#111] hover:border-steel/30 transition-colors px-4 py-2 rounded text-xs uppercase tracking-widest text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (loading || !project) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-muted text-sm">Loading project...</div>
      </div>
    );
  }

  const config = project.portalConfig;
  // The production's zone, not the reader's browser. UTC only if an older
  // payload predates the field.
  const timeZone = project.timeZone || "UTC";
  const currentStageIndex = CLIENT_STAGES.findIndex((s) => s.key === config.stage);
  const stageInfo = STAGE_DESCRIPTIONS[config.stage] || STAGE_DESCRIPTIONS.discovery;

  function fileIcon(mimeType: string): string {
    if (mimeType.startsWith("image/")) return "\uD83D\uDDBC\uFE0F";
    if (mimeType.startsWith("video/")) return "\uD83C\uDFAC";
    if (mimeType === "application/pdf") return "\uD83D\uDCC4";
    if (mimeType.includes("zip")) return "\uD83D\uDCE6";
    return "\uD83D\uDCC1";
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }

  return (
    <div className="min-h-screen bg-black">
      {/* Top bar */}
      <div className="flex justify-between items-center px-6 py-4 border-b border-[#1a1a1a]">
        <BrandMark
          companyName={brand.companyName}
          logoUrl={brand.logoUrl}
          accentColor={brand.accentColor}
          size={24}
        />
        <div className="flex items-center gap-4">
          <span className="text-xs text-muted">{userName}</span>
          <button
            onClick={handleLogout}
            className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors"
          >
            Sign out
          </button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6">
        {/* Hero section */}
        <section
          aria-labelledby="portal-project-title"
          className="pt-10 pb-6"
          style={{ background: "linear-gradient(180deg, #0f1520 0%, #0a0a0a 100%)" }}
        >
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#4488ff] mb-1 font-[family-name:var(--font-heading)]">
            {project.clientName || ""}
          </div>
          <h1
            id="portal-project-title"
            className="text-2xl font-bold text-white tracking-tight font-[family-name:var(--font-heading)]"
          >
            {project.title}
          </h1>
          {config.description && (
            <p className="text-sm text-muted mt-2">{config.description}</p>
          )}
        </section>

        {/* Progress bar */}
        <div className="pb-6">
          <div className="flex gap-[3px] mb-2">
            {CLIENT_STAGES.map((stage, i) => {
              let bg = "#1a1a2a";
              if (i < currentStageIndex) bg = "#44cc88";
              else if (i === currentStageIndex) bg = "#4488ff";

              return (
                <div
                  key={stage.key}
                  className={`flex-1 h-[5px] ${i === 0 ? "rounded-l" : ""} ${i === CLIENT_STAGES.length - 1 ? "rounded-r" : ""} ${i === currentStageIndex ? "portal-stage-current" : ""}`}
                  style={{ backgroundColor: bg }}
                />
              );
            })}
          </div>
          <div className="flex justify-between">
            {CLIENT_STAGES.map((stage, i) => (
              <span
                key={stage.key}
                className="text-[8px] tracking-[0.08em] uppercase font-[family-name:var(--font-heading)]"
                style={{
                  color: i < currentStageIndex ? "#44cc88" : i === currentStageIndex ? "#4488ff" : "#333",
                  fontWeight: i === currentStageIndex ? 600 : 400,
                }}
              >
                {stage.label}
              </span>
            ))}
          </div>
        </div>

        {/* Educational context */}
        <div className="mb-6 p-5 bg-[#0f1520] border border-[#1a2a3a] rounded-lg">
          <h2 className="text-[10px] uppercase tracking-[0.12em] text-[#4488ff] mb-2 font-[family-name:var(--font-heading)] font-normal">
            What&apos;s Happening Now: {stageInfo.title}
          </h2>
          <p className="text-sm text-[#999] leading-relaxed">{stageInfo.description}</p>
        </div>

        {/* Timeline */}
        {config.milestones.length > 0 && (
          <div className="mb-6">
            <h2 className="text-[10px] uppercase tracking-[0.12em] text-[#555] mb-4 font-[family-name:var(--font-heading)] font-normal">
              Project Timeline
            </h2>
            <div className="relative pl-5 border-l-2 border-[#1a1a1a]">
              {config.milestones.map((m: PortalMilestone, i: number) => {
                const isCurrent = !m.completed && (i === 0 || config.milestones[i - 1]?.completed);
                return (
                  <div key={i} className="mb-4 relative">
                    <div
                      className="absolute -left-[23px] top-[2px] w-[10px] h-[10px] rounded-full"
                      style={{
                        background: m.completed ? "#44cc88" : isCurrent ? "#4488ff" : "#222",
                        border: !m.completed && !isCurrent ? "2px solid #333" : "none",
                        boxShadow: isCurrent ? "0 0 8px #4488ff60" : "none",
                      }}
                    />
                    <div className={`text-xs ${m.completed ? "text-[#888]" : isCurrent ? "text-white font-semibold" : "text-[#444]"}`}>
                      {m.label}
                    </div>
                    <div className={`text-[10px] ${isCurrent ? "text-[#4488ff]" : m.completed ? "text-[#444]" : "text-[#333]"}`}>
                      {m.date}{isCurrent ? " (In Progress)" : ""}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Invoices. The client pays the QuickBooks invoice: each row links to
            the QuickBooks view-and-pay page once QuickBooks has issued one, the
            same page the QuickBooks email opens, so the two can never disagree. */}
        {(invoicesFailed || (invoices && invoices.length > 0)) && (
          <section aria-label="Invoices" className="mb-6 bg-[#0f1520] border border-[#1a2a3a] rounded-lg p-4">
            <h2 className="text-[10px] uppercase tracking-[0.12em] text-[#4488ff] mb-3 font-[family-name:var(--font-heading)] font-normal">
              Invoices
            </h2>
            {invoicesFailed ? (
              <p role="alert" className="text-xs text-muted leading-relaxed">
                Invoices could not be loaded. Reload the page, or use the link in the QuickBooks email.
              </p>
            ) : (
              <div className="space-y-2">
                {invoices!.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center gap-3 p-3 bg-black/40 rounded">
                    <div className="flex-1 min-w-[12rem]">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-white">{inv.number}</span>
                        {inv.isDeposit && (
                          <span className="text-[8px] uppercase tracking-widest bg-[#333]/40 text-muted px-1.5 py-0.5 rounded">Deposit</span>
                        )}
                        <span className={`text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded ${
                          inv.status === "paid" ? "bg-[#44cc88]/10 text-[#44cc88]" :
                          inv.status === "overdue" ? "bg-red-900/40 text-red-400" :
                          "bg-[#4488ff]/10 text-[#4488ff]"
                        }`}>{INVOICE_STATUS_META[inv.status]?.label ?? inv.status}</span>
                      </div>
                      <div className="text-[10px] text-muted mt-1">
                        {inv.status === "paid"
                          ? `Paid in full, ${portalMoney(inv.totalCents, inv.currency)}`
                          : `${portalMoney(inv.dueCents, inv.currency)} due${inv.dueAt ? ` by ${portalDate(inv.dueAt, timeZone)}` : ""}${inv.paidCents > 0 ? `, ${portalMoney(inv.paidCents, inv.currency)} received` : ""}`}
                      </div>
                      {inv.memo && <div className="text-[10px] text-[#555] mt-1">{inv.memo}</div>}
                    </div>
                    {inv.payUrl ? (
                      <a
                        href={inv.payUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] uppercase tracking-[0.12em] bg-[#4488ff] text-black px-3 py-1.5 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
                      >
                        View and pay in QuickBooks
                      </a>
                    ) : inv.clientMessage ? (
                      <span className="text-[10px] text-muted max-w-[16rem]">{inv.clientMessage}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Action cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pb-4">
          <button
            onClick={() => { setView(view === "tasks" ? "overview" : "tasks"); loadTasks(); markNotificationsRead(); }}
            className="bg-[#111] border border-[#2a2a1a] rounded-lg p-4 text-left hover:border-[#d4a054]/40 transition-colors"
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-[6px] h-[6px] bg-[#d4a054] rounded-full" />
              <span className="text-[9px] uppercase tracking-[0.12em] text-[#d4a054] font-[family-name:var(--font-heading)]">Action Needed</span>
              {(project.tasksForClientCount > 0) && (
                <span className="ml-auto text-[9px] bg-[#d4a054] text-black px-1.5 py-0.5 rounded-full font-bold">{project.tasksForClientCount}</span>
              )}
            </div>
            <p className="text-xs text-muted">
              {project.tasksForClientCount > 0 ? `${project.tasksForClientCount} pending` : "No tasks"}
            </p>
          </button>
          <button
            onClick={() => { setView(view === "screening" ? "overview" : "screening"); loadScreening(); }}
            className="bg-[#111] border border-[#1a2a1a] rounded-lg p-4 text-left hover:border-[#44cc88]/40 transition-colors"
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-[6px] h-[6px] bg-[#44cc88] rounded-full" />
              <span className="text-[9px] uppercase tracking-[0.12em] text-[#44cc88] font-[family-name:var(--font-heading)]">Screening Room</span>
              {(project.screeningCount > 0) && (
                <span className="ml-auto text-[9px] bg-[#44cc88] text-black px-1.5 py-0.5 rounded-full font-bold">{project.screeningCount}</span>
              )}
            </div>
            <p className="text-xs text-muted">
              {project.screeningCount > 0 ? `${project.screeningCount} deliverable${project.screeningCount !== 1 ? "s" : ""}` : "No reviews yet"}
            </p>
          </button>
          <div className="bg-[#111] border border-[#1a1a1a] rounded-lg p-4">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-[6px] h-[6px] bg-[#666] rounded-full" />
              <span className="text-[9px] uppercase tracking-[0.12em] text-[#666] font-[family-name:var(--font-heading)]">Documents</span>
            </div>
            <p className="text-xs text-white">{project.documentsCount} project documents</p>
          </div>
          <button
            onClick={() => { setView(view === "assets" ? "overview" : "assets"); loadAssets(); }}
            className="bg-[#111] border border-[#1a1a1a] rounded-lg p-4 text-left hover:border-[#666]/60 transition-colors"
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-[6px] h-[6px] bg-[#666] rounded-full" />
              <span className="text-[9px] uppercase tracking-[0.12em] text-[#666] font-[family-name:var(--font-heading)]">Your Assets</span>
            </div>
            <p className="text-xs text-white">{project.assetsCount} files</p>
          </button>
          <button
            onClick={() => { setView(view === "files" ? "overview" : "files"); loadProjectFiles(); }}
            className="bg-[#111] border border-[#1a1a1a] rounded-lg p-4 text-left hover:border-[#F5A623]/40 transition-colors"
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-[6px] h-[6px] bg-[#F5A623] rounded-full" />
              <span className="text-[9px] uppercase tracking-[0.12em] text-[#F5A623] font-[family-name:var(--font-heading)]">Project Files</span>
            </div>
            <p className="text-xs text-muted">Share files with Production</p>
          </button>
        </div>

        {/* Task Board */}
        {view === "tasks" && (
          <div className="pb-12 space-y-4">
            <div className="flex items-center justify-between">
              <button onClick={() => setView("overview")} className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors">
                Back to overview
              </button>
              <button
                onClick={() => setShowNewRequest(true)}
                className="text-[10px] uppercase tracking-widest bg-[#d4a054] text-black px-3 py-1.5 rounded hover:bg-[#e0b060] transition-colors font-[family-name:var(--font-heading)]"
              >
                + New Request
              </button>
            </div>

            {showNewRequest && (
              <div className="p-4 bg-[#111] border border-[#2a2a1a] rounded-lg space-y-3">
                <div className="text-[10px] uppercase tracking-[0.12em] text-[#d4a054] font-[family-name:var(--font-heading)]">
                  New Request for Production
                </div>
                <input aria-label="What do you need?"
                  type="text"
                  value={newRequestTitle}
                  onChange={(e) => setNewRequestTitle(e.target.value)}
                  placeholder="What do you need?"
                  className="w-full bg-black/60 border border-[#222] text-white text-sm px-3 py-2 rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#d4a054] transition-colors"
                  autoFocus
                />
                <textarea aria-label="Add details (optional)"
                  value={newRequestDesc}
                  onChange={(e) => setNewRequestDesc(e.target.value)}
                  placeholder="Add details (optional)"
                  className="w-full bg-black/60 border border-[#222] text-white text-sm px-3 py-2 rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#d4a054] transition-colors resize-none h-16"
                />
                <div className="flex gap-2">
                  <button onClick={createRequest} disabled={!newRequestTitle.trim()} className="text-[10px] uppercase tracking-widest bg-[#d4a054] text-black px-3 py-1.5 rounded hover:bg-[#e0b060] transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]">
                    Submit
                  </button>
                  <button onClick={() => { setShowNewRequest(false); setNewRequestTitle(""); setNewRequestDesc(""); }} className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-3 py-1.5 transition-colors">
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* From Production */}
            <div className="bg-[#0f1520] border border-[#1a2a3a] rounded-lg p-4">
              <h2 className="text-[10px] uppercase tracking-[0.12em] text-[#4488ff] mb-3 font-[family-name:var(--font-heading)] font-normal">
                From Production
              </h2>
              {tasks.fromGlm.length === 0 ? (
                <p className="text-xs text-muted leading-relaxed">
                  Nothing needs you right now. When the team is waiting on
                  something from your side, a file, an approval, a decision,
                  it shows up here and you check it off.
                </p>
              ) : (
                <div className="space-y-2">
                  {tasks.fromGlm.map((t) => (
                    <div key={t.id} className="flex items-center gap-3 p-2 bg-black/40 rounded">
                      <button
                        onClick={() => t.status !== "done" && completeTask(t.id)}
                        aria-label={t.status === "done" ? "Task completed" : "Mark task complete"}
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          t.status === "done" ? "bg-[#44cc88] border-[#44cc88]" : "border-[#333] hover:border-[#4488ff]"
                        }`}
                      >
                        {t.status === "done" && <span className="text-black text-[10px]">&#10003;</span>}
                      </button>
                      <div className="flex-1 min-w-0">
                        <span className={`text-sm ${t.status === "done" ? "text-muted line-through" : "text-white"}`}>{t.title}</span>
                        {t.dueDate && <span className="text-[10px] text-muted ml-2">{portalDate(t.dueDate, timeZone)}</span>}
                      </div>
                      {t.priority === "urgent" && <span className="text-[8px] uppercase tracking-widest bg-red-900/40 text-red-400 px-1.5 py-0.5 rounded">Urgent</span>}
                      <span className={`text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded ${
                        t.status === "done" ? "bg-[#44cc88]/10 text-[#44cc88]" :
                        t.status === "in_progress" ? "bg-[#4488ff]/10 text-[#4488ff]" :
                        "bg-[#333]/40 text-muted"
                      }`}>{t.status.replace("_", " ")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Your Requests */}
            <div className="bg-[#111] border border-[#2a2a1a] rounded-lg p-4">
              <h2 className="text-[10px] uppercase tracking-[0.12em] text-[#d4a054] mb-3 font-[family-name:var(--font-heading)] font-normal">
                Your Requests
              </h2>
              {tasks.clientRequests.length === 0 ? (
                <p className="text-xs text-muted">You haven&apos;t submitted any requests yet.</p>
              ) : (
                <div className="space-y-2">
                  {tasks.clientRequests.map((t) => (
                    <div key={t.id} className="flex items-center gap-3 p-2 bg-black/40 rounded">
                      <div className={`w-[6px] h-[6px] rounded-full shrink-0 ${
                        t.status === "done" ? "bg-[#44cc88]" :
                        t.status === "in_progress" ? "bg-[#4488ff]" :
                        "bg-[#333]"
                      }`} />
                      <div className="flex-1 min-w-0">
                        <span className={`text-sm ${t.status === "done" ? "text-muted" : "text-white"}`}>{t.title}</span>
                        <span className="text-[10px] text-[#333] ml-2">{portalDate(t.createdAt, timeZone)}</span>
                      </div>
                      <span className={`text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded ${
                        t.status === "done" ? "bg-[#44cc88]/10 text-[#44cc88]" :
                        t.status === "in_progress" ? "bg-[#4488ff]/10 text-[#4488ff]" :
                        "bg-[#333]/40 text-muted"
                      }`}>{t.status.replace("_", " ")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Asset Library */}
        {view === "assets" && (
          <div className="pb-12 space-y-3">
            <button onClick={() => setView("overview")} className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors">
              Back to overview
            </button>

            {assetUploadPending && (
              <p className="text-xs text-muted">{assetUploadPending}</p>
            )}

            {CLIENT_STAGES.map((stage) => {
              const stageAssets = assets[stage.key] || [];
              const isExpanded = expandedStage === stage.key;
              return (
                <div key={stage.key} className="bg-[#111] border border-[#1a1a1a] rounded-lg overflow-hidden">
                  <button
                    onClick={() => setExpandedStage(isExpanded ? null : stage.key)}
                    className="w-full flex items-center justify-between px-4 py-3 hover:bg-[#151515] transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] uppercase tracking-[0.12em] text-white font-[family-name:var(--font-heading)]">{stage.label}</span>
                      <span className="text-[10px] text-muted">{stageAssets.length} file{stageAssets.length !== 1 ? "s" : ""}</span>
                    </div>
                    <span className="text-muted text-xs">{isExpanded ? "\u25B2" : "\u25BC"}</span>
                  </button>

                  {isExpanded && (
                    <div className="px-4 pb-4 border-t border-[#1a1a1a]">
                      <label className="block mt-3 mb-3 p-4 border border-dashed border-[#333] rounded-lg text-center cursor-pointer hover:border-[#555] transition-colors">
                        <input
                          type="file"
                          multiple
                          accept={FILE_UPLOAD_ACCEPT}
                          className="hidden"
                          onChange={(e) => e.target.files && handleFileUpload(stage.key, e.target.files)}
                        />
                        <span className="text-xs text-muted">
                          {uploadingStage === stage.key ? "Uploading..." : "Drop files here or click to upload"}
                        </span>
                      </label>

                      {stageAssets.length === 0 ? (
                        <p className="text-xs text-muted leading-relaxed">
                          Nothing here yet. Use the box above to add the first
                          file, or wait for the team to post theirs. Anything
                          either side uploads to this stage stays here for the
                          whole job.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {stageAssets.map((a) => (
                            <div key={a.id} className="flex items-center gap-3 p-2 bg-black/40 rounded text-sm">
                              <span className="text-[10px] text-muted w-8">{fileIcon(a.fileType)}</span>
                              <a href={a.blobUrl} target="_blank" rel="noopener noreferrer" className="flex-1 text-white hover:text-[#4488ff] truncate transition-colors">{a.fileName}</a>
                              <span className="text-[10px] text-muted">{formatFileSize(a.fileSize)}</span>
                              <span className="text-[10px] text-[#333]">{a.uploadedByName}</span>
                              {a.uploadedBy === "client" && (
                                <button onClick={() => deleteAsset(a.id)} className="text-muted hover:text-red-400 text-[10px]">Delete</button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Project Files */}
        {view === "files" && (
          <div className="space-y-6">
            <button
              onClick={() => setView("overview")}
              className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors"
            >
              Back to overview
            </button>

            {/* Upload Area */}
            <div className="border border-[#333] rounded-lg p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={fileCategory}
                  onChange={(e) => setFileCategory(e.target.value)}
                  className="bg-[#111] border border-[#333] text-white text-sm rounded px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#F5A623] appearance-none cursor-pointer"
                >
                  {PROJECT_FILE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
                <input aria-label="Notes (optional)"
                  type="text"
                  value={fileNotes}
                  onChange={(e) => setFileNotes(e.target.value)}
                  placeholder="Notes (optional)"
                  className="bg-[#111] border border-[#333] text-white text-sm rounded px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-[#F5A623] placeholder:text-[#555]"
                />
              </div>
              <label className="block p-4 border border-dashed border-[#333] rounded-lg text-center cursor-pointer hover:border-[#555] transition-colors">
                <input
                  type="file"
                  multiple
                  accept={FILE_UPLOAD_ACCEPT}
                  className="hidden"
                  onChange={(e) => e.target.files && handleFileUploadSubmit(e.target.files)}
                />
                <span className="text-xs text-[#777]">
                  {uploadingFile ? "Uploading..." : "Drop files here or click to upload"}
                </span>
              </label>
              {fileUploadPending && (
                <p className="text-xs text-muted mt-2">{fileUploadPending}</p>
              )}
            </div>

            {/* File List */}
            {loadingFiles ? (
              <p className="text-[#777] text-sm">Loading files...</p>
            ) : filesLoadFailed ? (
              <LoadFailureNotice
                what="your files"
                onRetry={() => loadProjectFiles()}
              />
            ) : projectFiles.length === 0 ? (
              <p className="text-[#777] text-sm text-center py-8">
                No files yet. Upload documents to share with the production team.
              </p>
            ) : (
              PROJECT_FILE_CATEGORIES.filter((cat) =>
                projectFiles.some((f) => f.category === cat.value)
              ).map((cat) => (
                <div key={cat.value}>
                  <h3 className="text-[10px] uppercase tracking-widest text-[#777] font-[family-name:var(--font-heading)] mb-2">
                    {cat.label}
                  </h3>
                  <div className="space-y-1">
                    {projectFiles
                      .filter((f) => f.category === cat.value)
                      .map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between p-3 border border-[#222] rounded"
                        >
                          <div className="min-w-0">
                            <a
                              // SEC P0-2: project files are private
                              // blobs. Read through the portal-auth-
                              // gated proxy.
                              href={`/api/portal/projects/${projectId}/files/${file.id}/content?download=1`}
                              className="text-sm text-[#F5A623] hover:text-white truncate block transition-colors"
                            >
                              {file.fileName}
                            </a>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[10px] text-[#777]">
                                {file.uploadedByName}
                              </span>
                              <span className="text-[10px] text-[#555]">
                                {portalDate(file.createdAt, timeZone)}
                              </span>
                            </div>
                            {file.notes && (
                              <p className="text-[10px] text-[#555] mt-0.5">{file.notes}</p>
                            )}
                          </div>
                          {file.uploadedBy === "client" && (
                            <button
                              onClick={() => handleDeleteFile(file.id)}
                              className="text-[10px] text-red-400/60 hover:text-red-400 ml-3 shrink-0 transition-colors"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Screening Room */}
        {view === "screening" && (
          <div className="pb-12 space-y-4">
            <button onClick={() => setView("overview")} className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors">
              Back to overview
            </button>

            {screeningLoadFailed ? (
              <LoadFailureNotice
                what="what is ready to watch"
                onRetry={() => loadScreening()}
              />
            ) : deliverables.length === 0 ? (
              <div className="bg-[#111] border border-[#1a1a1a] rounded-lg p-8">
                <p className="text-white text-sm">
                  Nothing is ready to watch yet.
                </p>
                <p className="text-muted text-xs mt-2 leading-relaxed max-w-md">
                  When the team posts a cut for review it plays here. You leave
                  notes on it, then either approve it or ask for a revision,
                  and each new cut opens a fresh round with the old notes kept
                  alongside.
                </p>
              </div>
            ) : activeDeliverable ? (
              <>
                {/* Now Showing */}
                <section
                  aria-labelledby="portal-now-showing"
                  className="bg-[#0a0a0a] border border-[#1a2a1a] rounded-lg overflow-hidden"
                >
                  <div className="px-4 pt-4">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-[#44cc88] mb-1 font-[family-name:var(--font-heading)]">
                      Now Showing
                    </div>
                    <h2
                      id="portal-now-showing"
                      className="text-lg font-bold text-white font-[family-name:var(--font-heading)]"
                    >
                      {activeDeliverable.title}
                    </h2>
                    {activeDeliverable.description && (
                      <p className="text-xs text-muted mt-1">{activeDeliverable.description}</p>
                    )}
                    {(activeDeliverable.format || activeDeliverable.duration) && (
                      <p className="text-[10px] text-[#333] mt-1">
                        {[activeDeliverable.format, activeDeliverable.duration].filter(Boolean).join(" \u00B7 ")}
                      </p>
                    )}
                    {/* The cut's standing, so a client who just approved it
                        sees that the approval took instead of a page that
                        looks exactly as it did before they pressed. The
                        review room shows its own decision, and this line
                        would go stale under it, so it shows only without one. */}
                    {(activeDeliverable._count?.versions ?? 0) === 0 && (
                    <p
                      data-testid="portal-deliverable-status"
                      className={`text-[9px] uppercase tracking-widest mt-2 ${
                        activeDeliverable.status === "APPROVED" || activeDeliverable.status === "DELIVERED"
                          ? "text-[#44cc88]"
                          : activeDeliverable.status === "REVISION"
                            ? "text-[#d4a054]"
                            : "text-muted"
                      }`}
                    >
                      {activeDeliverable.status === "APPROVED"
                        ? "Approved"
                        : activeDeliverable.status === "REVISION"
                          ? "Revision requested"
                          : activeDeliverable.status.replace("_", " ")}
                    </p>
                    )}
                  </div>

                  {(activeDeliverable._count?.versions ?? 0) > 0 && activeReviewTransport ? (
                    <div className="min-h-[70vh]">
                      <ReviewRoom
                        transport={activeReviewTransport}
                        can={{ comment: true, decide: true, internalNotes: false }}
                        headerSlot={null}
                        reloadKey={0}
                      />
                    </div>
                  ) : (
                    <div className="p-8 text-center">
                      <p className="text-white text-sm">No cut shared yet</p>
                      <p className="text-muted text-xs mt-2 leading-relaxed max-w-md mx-auto">
                        When the team shares a cut, you can watch it and leave
                        notes here.
                      </p>
                    </div>
                  )}
                </section>

                {/* Downloads (for approved deliverables) */}
                {(activeDeliverable.status === "APPROVED" || activeDeliverable.status === "DELIVERED") && activeDeliverable.downloadableFiles.length > 0 && (
                  <div className="bg-[#111] border border-[#1a2a1a] rounded-lg p-4">
                    <h3 className="text-[10px] uppercase tracking-[0.12em] text-[#44cc88] mb-3 font-[family-name:var(--font-heading)] font-normal">
                      Downloads Ready
                    </h3>
                    <div className="space-y-2">
                      {activeDeliverable.downloadableFiles.map((f) => (
                        <a
                          key={f.id}
                          // SEC P2-11: do not expose the raw blobUrl
                          // (forever-shareable). Route through the
                          // token-gated proxy that re-checks auth +
                          // deliverable status on every fetch.
                          href={`/api/portal/download/${f.downloadToken}/file`}
                          className="flex items-center gap-3 p-2 bg-black/40 rounded hover:bg-black/60 transition-colors"
                        >
                          <span className="text-sm text-white flex-1">{f.formatLabel}</span>
                          <span className="text-[10px] text-muted">{formatFileSize(f.fileSize)}</span>
                          <span className="text-[10px] text-[#44cc88] uppercase tracking-widest">Download</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Other deliverables */}
                {deliverables.length > 1 && (
                  <div>
                    <h3 className="text-[10px] uppercase tracking-[0.12em] text-[#555] mb-2 font-[family-name:var(--font-heading)] font-normal">
                      Other Deliverables
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {deliverables.filter((d) => d.id !== activeDeliverable.id).map((d) => (
                        <button
                          key={d.id}
                          onClick={() => setActiveDeliverable(d)}
                          className="bg-[#111] border border-[#1a1a1a] rounded-lg p-3 text-left hover:border-[#44cc88]/30 transition-colors"
                        >
                          <span className="text-xs text-white block truncate">{d.title}</span>
                          {d.format && <span className="text-[10px] text-muted">{d.format}</span>}
                          <span className={`text-[8px] uppercase tracking-widest block mt-1 ${
                            d.status === "APPROVED" || d.status === "DELIVERED" ? "text-[#44cc88]" :
                            d.status === "REVISION" ? "text-[#d4a054]" : "text-muted"
                          }`}>{d.status.replace("_", " ")}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </div>

      <style jsx>{`
        /*
          The pulse marks which stage the project is on. It used to be an
          inline style, which no stylesheet rule can turn off without
          !important, so a visitor asking their operating system for reduced
          motion got a bar pulsing at them for as long as the page was open.
          A class can be overridden; an inline animation cannot.

          The colour still carries the meaning, so switching the animation off
          costs the reader nothing.
        */
        .portal-stage-current {
          animation: portalPulse 2s ease-in-out infinite;
        }
        @keyframes portalPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.6; }
        }
        @media (prefers-reduced-motion: reduce) {
          .portal-stage-current {
            animation: none;
          }
        }
      `}</style>
      {ConfirmDialogEl}
    </div>
  );
}
