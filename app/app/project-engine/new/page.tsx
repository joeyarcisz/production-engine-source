"use client";

/**
 * New Intake: drop files, get an estimate.
 *
 * One gesture starts everything. Dropping files runs upload, document
 * extraction, brief creation, the detail parse, and the scope + estimate
 * draft as a single chain, then lands on the brief workspace. The producer
 * is not asked to pick an action, apply extracted fields one at a time, or
 * fill a form first.
 *
 * The manual fields still exist behind a closed disclosure. Extraction cannot
 * invent a budget the documents never stated, and the brief PATCH route does
 * not accept most of these columns, so this stays the only place to type them.
 * Anything entered there is passed to extraction as `currentFields` and is
 * never overwritten by a draft.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import {
  PROJECT_TYPE_OPTIONS,
  INTAKE_STAGE_OPTIONS,
  SCHEDULE_FLEXIBILITY_OPTIONS,
  INTAKE_FIELD_HELP,
} from "@/lib/intake-types";
import {
  INTAKE_DOCUMENT_MAX_FILES,
  INTAKE_DOCUMENT_MAX_FILE_SIZE,
} from "@/lib/intake-document-upload";
import {
  applyExtractedDrafts,
  buildBriefPayload,
  emptyIntakeFields,
  hasReadableBriefText,
  type IntakeAutofillField,
  type IntakeExtractedDraft,
  type IntakeFieldValues,
} from "@/lib/project-engine/intake-autofill";
import {
  applyStepFailure,
  applyStepUpdate,
  type RunStep,
  type StepKey,
  type StepState,
} from "@/lib/project-engine/intake-steps";
import ProjectPersonSearchField, {
  type ProjectPersonSearchResult,
} from "@/components/admin/production/ProjectPersonSearchField";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";

const RETRYABLE_ASSISTANT_STATUSES = new Set([500, 502, 503, 504]);
const MAX_FILE_SIZE_LABEL = `${Math.round(INTAKE_DOCUMENT_MAX_FILE_SIZE / (1024 * 1024))} MB`;

const inputClasses =
  "mt-1 w-full bg-black/40 border border-card-border px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
const dateInputClasses = inputClasses.replace("mt-1 ", "");
const labelText =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
const helpText = "text-[10px] text-muted/70 mt-1";

interface SelectedFile {
  clientId: string;
  file: File;
}

interface UploadedDocumentDescriptor {
  clientId: string;
  filename: string;
  requestedPathname: string;
  pathname: string;
  url: string;
  contentType: string;
  size: number;
}

interface PreparedUploadResponse {
  uploadSessionId: string;
  files: {
    clientId: string;
    filename: string;
    pathname: string;
  }[];
}

interface ExtractedDocumentStatus {
  id: string | null;
  clientId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  extractionStatus: string;
  warnings: string[];
  error?: string;
}

interface ExtractionResponse {
  uploadSessionId: string;
  extractionRunId: string;
  status: string;
  documents: ExtractedDocumentStatus[];
  fieldDrafts: IntakeExtractedDraft[];
  /* The structured parse the extraction pass already derived from these same
     files. Sent on to the parse step so the chain does not run a second model
     pass over text it just finished reading. */
  parsedBrief?: unknown;
  summary: string;
  conflicts: {
    field: string;
    message: string;
    sourceDocumentIds: string[];
  }[];
}

const STEP_LABELS: Record<StepKey, string> = {
  upload: "Upload the files",
  read: "Read the documents",
  create: "Create the intake",
  parse: "Extract project details",
  // Not "Build": this step books the run and the producer leaves. A tick next
  // to "Build scope and estimate" would read as an estimate that is finished.
  estimate: "Start scope and estimate",
};

const STEP_MARKS: Record<StepState, string> = {
  pending: "·",
  active: "→",
  done: "✓",
  skipped: "–",
  failed: "×",
};

function buildSteps(hasFiles: boolean): RunStep[] {
  const keys: StepKey[] = hasFiles
    ? ["upload", "read", "create", "parse", "estimate"]
    : ["create", "parse", "estimate"];
  return keys.map((key) => ({
    key,
    label: STEP_LABELS[key],
    state: "pending" as StepState,
  }));
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

async function postAssistantStep(href: string, body?: unknown) {
  return fetch(href, {
    method: "POST",
    credentials: "include",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
}

async function postEstimateDraftWithRetry(href: string, onRetry: () => void) {
  const first = await postAssistantStep(href);
  if (!RETRYABLE_ASSISTANT_STATUSES.has(first.status)) return first;

  onRetry();
  await new Promise((resolve) => setTimeout(resolve, 1200));
  return postAssistantStep(href);
}

async function errorMessageFrom(response: Response, fallback: string) {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error ?? fallback;
}

/* Line-art marks, 20px on a 24 grid. They label the three ways in so the
   producer can tell them apart at a glance; they carry no state and are hidden
   from the accessibility tree. */
const markProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function FolderDropMark({ className }: { className?: string }) {
  return (
    <svg {...markProps} className={className}>
      <path d="M3 19.5V5.75a.75.75 0 0 1 .75-.75h4.6l1.65 2.1h9.25a.75.75 0 0 1 .75.75V19.5a.75.75 0 0 1-.75.75H3.75A.75.75 0 0 1 3 19.5Z" />
      <path d="M12 10.5v5" />
      <path d="M9.9 13.4 12 15.5l2.1-2.1" />
    </svg>
  );
}

function NotesMark({ className }: { className?: string }) {
  return (
    <svg {...markProps} className={className}>
      <path d="M6 3.5h7.4L18.5 8.6v11.9H6V3.5Z" />
      <path d="M13.4 3.5v5.1h5.1" />
      <path d="M8.9 13.2h6.6M8.9 16.4h6.6" />
    </svg>
  );
}

function PencilMark({ className }: { className?: string }) {
  return (
    <svg {...markProps} className={className}>
      <path d="M4.5 19.5h3.6L19.2 8.4a1.9 1.9 0 0 0-2.7-2.7L5.4 16.8v2.7Z" />
      <path d="m15.2 7 2.7 2.7" />
    </svg>
  );
}

function Field({
  label,
  helperKey,
  children,
}: {
  label: string;
  helperKey: string;
  children: React.ReactNode;
}) {
  const help = INTAKE_FIELD_HELP[helperKey];
  return (
    <label className="block">
      <span className={labelText}>{label}</span>
      {children}
      {help && <p className={helpText}>{help}</p>}
    </label>
  );
}

function DetailSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function NewBriefPage() {
  const [fields, setFields] = useState<IntakeFieldValues>(emptyIntakeFields);
  const [selectedPrimaryContact, setSelectedPrimaryContact] =
    useState<ProjectPersonSearchResult | null>(null);

  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<RunStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [briefHref, setBriefHref] = useState<string | null>(null);
  const [documentIssues, setDocumentIssues] = useState<
    ExtractedDocumentStatus[]
  >([]);

  const [pastePanelOpen, setPastePanelOpen] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const setField = useCallback(
    (field: IntakeAutofillField, value: string) => {
      setFields((current) => ({ ...current, [field]: value }));
      setError(null);
    },
    [],
  );

  function markStep(key: StepKey, state: StepState, detail?: string) {
    setSteps((current) => applyStepUpdate(current, key, state, detail));
  }

  function failStep(key: StepKey, message: string) {
    setSteps((current) => applyStepFailure(current, key));
    setError(message);
  }

  function rejectFiles(selected: File[]): string | null {
    if (selected.length > INTAKE_DOCUMENT_MAX_FILES) {
      return `Drop ${INTAKE_DOCUMENT_MAX_FILES} files or fewer at a time.`;
    }
    const tooBig = selected.find(
      (file) => file.size > INTAKE_DOCUMENT_MAX_FILE_SIZE,
    );
    if (tooBig) return `${tooBig.name} is over ${MAX_FILE_SIZE_LABEL}.`;
    const empty = selected.find((file) => file.size === 0);
    if (empty) return `${empty.name} is empty.`;
    return null;
  }

  /**
   * Upload every selected file, then read them. Returns the extraction result
   * plus the descriptors so a retry can skip files that already landed.
   */
  async function uploadAndExtract(
    selected: SelectedFile[],
    currentFields: IntakeFieldValues,
    onStage: (key: StepKey) => void,
  ): Promise<ExtractionResponse> {
    const prepareRes = await fetch(
      "/api/scope-engine/intake-documents/upload/prepare",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          files: selected.map(({ clientId, file }) => ({
            clientId,
            name: file.name,
            size: file.size,
            contentType: file.type || "application/octet-stream",
          })),
        }),
      },
    );
    const preparedBody = (await prepareRes
      .json()
      .catch(() => ({}))) as Partial<PreparedUploadResponse> & {
      error?: string;
    };
    if (!prepareRes.ok || !preparedBody.uploadSessionId || !preparedBody.files) {
      throw new Error(
        preparedBody.error ??
          "The dropped files could not be prepared for upload.",
      );
    }

    const prepared = preparedBody as PreparedUploadResponse;
    const descriptors: UploadedDocumentDescriptor[] = [];
    const uploadFailures: ExtractedDocumentStatus[] = [];
    const pendingUploads = prepared.files.flatMap((uploadFile) => {
      const match = selected.find(
        ({ clientId }) => clientId === uploadFile.clientId,
      );
      return match ? [{ uploadFile, selected: match }] : [];
    });
    const batchAbortSignal = AbortSignal.timeout(180_000);
    let nextUploadIndex = 0;
    let finishedUploadCount = 0;

    async function uploadNextFile() {
      while (nextUploadIndex < pendingUploads.length) {
        const item = pendingUploads[nextUploadIndex];
        nextUploadIndex += 1;
        const { uploadFile, selected: entry } = item;
        const contentType = entry.file.type || "application/octet-stream";
        try {
          const blob = await upload(uploadFile.pathname, entry.file, {
            access: "private",
            handleUploadUrl: "/api/scope-engine/intake-documents/upload",
            multipart: true,
            contentType,
            abortSignal: batchAbortSignal,
            clientPayload: JSON.stringify({
              uploadSessionId: prepared.uploadSessionId,
              clientId: entry.clientId,
              filename: uploadFile.filename,
              size: entry.file.size,
              contentType,
            }),
            onUploadProgress: ({ percentage }) => {
              markStep(
                "upload",
                "active",
                `${entry.file.name} at ${Math.round(percentage)}% (${finishedUploadCount} of ${pendingUploads.length} finished)`,
              );
            },
          });
          descriptors.push({
            clientId: entry.clientId,
            filename: uploadFile.filename,
            requestedPathname: uploadFile.pathname,
            pathname: blob.pathname,
            url: blob.url,
            contentType: blob.contentType || contentType,
            size: entry.file.size,
          });
        } catch {
          uploadFailures.push({
            id: null,
            clientId: entry.clientId,
            filename: entry.file.name,
            mimeType: contentType,
            sizeBytes: entry.file.size,
            extractionStatus: "failed",
            warnings: [],
            error: "Upload did not finish.",
          });
        } finally {
          finishedUploadCount += 1;
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(3, pendingUploads.length) }, () =>
        uploadNextFile(),
      ),
    );

    if (descriptors.length === 0) {
      setDocumentIssues(uploadFailures);
      throw new Error("No files finished uploading. Drop them again to retry.");
    }

    markStep(
      "upload",
      "done",
      `${plural(descriptors.length, "file", "files")} uploaded`,
    );
    onStage("read");
    markStep("read", "active");

    const res = await fetch("/api/scope-engine/intake-documents/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        uploadSessionId: prepared.uploadSessionId,
        files: descriptors,
        currentFields,
      }),
    });
    const body = (await res
      .json()
      .catch(() => ({}))) as Partial<ExtractionResponse> & { error?: string };

    if (!res.ok || !body.uploadSessionId || !body.extractionRunId) {
      setDocumentIssues([...(body.documents ?? []), ...uploadFailures]);
      throw new Error(body.error ?? "The documents could not be read.");
    }

    const result = body as ExtractionResponse;
    const issues = [
      ...result.documents.filter(
        (document) =>
          document.extractionStatus !== "extracted" ||
          document.warnings.length > 0,
      ),
      ...uploadFailures,
    ];
    setDocumentIssues(issues);
    return result;
  }

  async function runIntake(selected: SelectedFile[], text: string) {
    // Once a brief is saved, another run here would save a second brief for
    // the same job. Anything left to do happens on the saved brief.
    if (running || briefHref) return;

    const fileError = rejectFiles(selected.map(({ file }) => file));
    if (fileError) {
      setError(fileError);
      return;
    }
    if (selected.length === 0 && text.trim().length < 10) {
      setError(
        "Drop a file, or paste at least a sentence of the client's request.",
      );
      return;
    }

    setRunning(true);
    setError(null);
    setBriefHref(null);
    setDocumentIssues([]);
    setSteps(buildSteps(selected.length > 0));

    // The chain resolves field values locally. React state writes are async,
    // so reading `fields` back after extraction would send the pre-extraction
    // values to the API.
    let resolved: IntakeFieldValues = {
      ...fields,
      rawText: text.trim() || fields.rawText,
    };
    const filenames = selected.map(({ file }) => file.name);
    let stagedDocumentIds: string[] = [];
    let extractionRunId: string | null = null;
    let extractedParsedBrief: unknown = null;

    // Tracked locally because the catch below has to blame the right step and
    // the `steps` state it would otherwise read is a render behind.
    let documentStage: StepKey = "upload";

    try {
      if (selected.length > 0) {
        markStep("upload", "active");
        const extraction = await uploadAndExtract(selected, resolved, (key) => {
          documentStage = key;
        });
        const applied = applyExtractedDrafts(resolved, extraction.fieldDrafts);
        resolved = applied.fields;
        stagedDocumentIds = extraction.documents.flatMap((document) =>
          document.id ? [document.id] : [],
        );
        extractionRunId = extraction.extractionRunId;
        extractedParsedBrief = extraction.parsedBrief ?? null;
        markStep(
          "read",
          "done",
          applied.applied.length > 0
            ? `${plural(applied.applied.length, "detail", "details")} pulled from the documents`
            : "Text captured, no fields were confident enough to fill",
        );
      }
    } catch (thrown) {
      failStep(
        documentStage,
        thrown instanceof Error
          ? thrown.message
          : "The files could not be processed.",
      );
      setRunning(false);
      return;
    }

    markStep("create", "active");
    let briefId: string;
    try {
      const payload = buildBriefPayload({
        fields: resolved,
        filenames,
        contactPersonId: selectedPrimaryContact?.id ?? null,
        stagedDocumentIds,
        extractionRunId,
      });
      const res = await fetch("/api/scope-engine/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        failStep("create", await errorMessageFrom(res, "Could not create the intake."));
        setRunning(false);
        return;
      }
      briefId = ((await res.json()) as { id: string }).id;
    } catch {
      failStep("create", "Could not create the intake. Try again.");
      setRunning(false);
      return;
    }

    const detailHref = `/app/project-engine/briefs/${briefId}`;
    setBriefHref(detailHref);
    markStep("create", "done");

    // Nothing readable came out of the files. The brief exists and the files
    // are attached to it, but running two model calls over a placeholder would
    // only describe the placeholder back.
    if (!hasReadableBriefText(resolved)) {
      markStep("parse", "skipped", "No readable text in the files");
      markStep("estimate", "skipped");
      setError(
        "The intake was saved with the files attached, but no readable text came out of them. Open it and add context by hand.",
      );
      setRunning(false);
      return;
    }

    markStep(
      "parse",
      "active",
      extractedParsedBrief ? "Reusing the read of the documents" : undefined,
    );
    const parseRes = await postAssistantStep(
      `/api/scope-engine/briefs/${briefId}/parse`,
      extractedParsedBrief ? { parsedBrief: extractedParsedBrief } : undefined,
    );
    if (!parseRes.ok) {
      failStep(
        "parse",
        `The intake was saved, but the detail parse failed: ${await errorMessageFrom(parseRes, "unknown error")}`,
      );
      setRunning(false);
      return;
    }
    markStep("parse", "done");

    // Book the scope packet and estimate, then leave. The run continues on the
    // server, and the brief workspace shows it landing. Waiting here bought the
    // producer nothing except a progress list: the brief already exists, the
    // files are already attached, and the workspace is where they were going.
    markStep("estimate", "active", "Starting");
    const estimateRes = await postEstimateDraftWithRetry(
      `/api/scope-engine/briefs/${briefId}/estimate-draft/start`,
      () => markStep("estimate", "active", "First attempt failed, retrying"),
    );
    if (!estimateRes.ok) {
      // The intake is saved and openable either way. This is the one case worth
      // holding the producer for, because nothing is running behind them.
      failStep(
        "estimate",
        `The intake was saved, but the estimate could not be started: ${await errorMessageFrom(estimateRes, "unknown error")}`,
      );
      setRunning(false);
      return;
    }
    markStep("estimate", "done", "Running in the background");

    window.location.assign(detailHref);
  }

  function handleFiles(list: FileList | null) {
    const selected = Array.from(list ?? []).map((file) => ({
      clientId: crypto.randomUUID(),
      file,
    }));
    if (selected.length === 0) return;
    void runIntake(selected, pastedText);
  }

  // Pasting the client's email straight onto the page is the second-most
  // common intake. Open the panel and hold the text; the producer presses the
  // button, because a stray paste should not start a model run.
  useEffect(() => {
    if (running || briefHref) return;

    function onPaste(event: ClipboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text || text.length < 10) return;
      setPastePanelOpen(true);
      setPastedText(text);
      setError(null);
    }

    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [running, briefHref]);

  // The drop zone, paste box and details form take a new job. They close once
  // this job's brief is saved, so a retry cannot file the job twice.
  const takingNewJob = !running && !briefHref;
  const activeStep = steps.find((step) => step.state === "active");

  return (
    <AdminPaperPage surfaceClassName="admin-paper-lattice">
      <div>
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          New Job
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
          Drop the files. Get an estimate.
        </h1>
      </div>

      {running || steps.length > 0 ? (
        <section className="border border-card-border bg-card p-5">
          <ol className="space-y-2" aria-live="polite">
            {steps.map((step) => (
              <li
                key={step.key}
                className={`flex items-baseline gap-3 text-sm ${
                  step.state === "pending" || step.state === "skipped"
                    ? "text-muted/70"
                    : step.state === "failed"
                      ? "text-red-700"
                      : "text-steel"
                }`}
              >
                <span
                  aria-hidden
                  className="w-3 shrink-0 font-[family-name:var(--font-heading)]"
                >
                  {STEP_MARKS[step.state]}
                </span>
                <span className="min-w-0">
                  {step.label}
                  {step.detail ? (
                    <span className="ml-2 text-xs text-muted">
                      {step.detail}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
          {activeStep ? (
            <p className="mt-4 text-xs text-muted">
              Leave this open. The estimate opens on its own when it is ready.
            </p>
          ) : null}
        </section>
      ) : null}

      {takingNewJob ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            handleFiles(event.dataTransfer.files);
          }}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-dragging={dragging}
            className="paper-drop-field flex w-full flex-col items-center justify-center gap-4 border border-dashed px-6 py-14 text-center transition-colors sm:py-20"
          >
            <span className="flex items-center gap-3">
              <FolderDropMark className="h-5 w-5 shrink-0 text-steel" />
              <span className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-widest text-steel">
                Drop files here
              </span>
            </span>
            <span className="max-w-2xl text-sm leading-relaxed text-chrome">
              Or click to choose. PDF, Word, Excel, PowerPoint, images, text,
              and CSV are all read.
            </span>
            <span className="text-xs text-muted">
              Up to {INTAKE_DOCUMENT_MAX_FILES} files, {MAX_FILE_SIZE_LABEL}{" "}
              each.
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </div>
      ) : null}

      {error ? (
        <div className="border border-red-500/40 bg-black/5 p-3 text-xs leading-relaxed text-red-700">
          <p>{error}</p>
        </div>
      ) : null}

      {briefHref && !running ? (
        <div className="border border-card-border bg-card p-4 text-sm text-steel">
          <p>This job is saved. Open it to finish; it can run the estimate again from there.</p>
          <a href={briefHref} className="mt-2 inline-block underline">
            Open the intake
          </a>
        </div>
      ) : null}

      {documentIssues.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {documentIssues.map((document) => (
            <div
              key={document.id ?? document.clientId}
              className="border border-card-border bg-black/15 px-3 py-2"
            >
              <p className="truncate text-xs text-chrome">
                {document.filename}
              </p>
              {document.error ? (
                <p className="mt-1 text-[10px] leading-relaxed text-red-700">
                  {document.error}
                </p>
              ) : null}
              {document.warnings.map((warning) => (
                <p
                  key={warning}
                  className="mt-1 text-[10px] leading-relaxed text-[#8a6228]"
                >
                  {warning}
                </p>
              ))}
            </div>
          ))}
        </div>
      ) : null}

      {takingNewJob ? (
        <details
          open={pastePanelOpen}
          onToggle={(event) => setPastePanelOpen(event.currentTarget.open)}
          className="border border-card-border bg-card"
        >
          <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel hover:bg-black/10">
            <NotesMark className="h-4 w-4 shrink-0 text-chrome" />
            No file? Paste the email or notes
          </summary>
          <div className="space-y-3 border-t border-card-border p-5">
            <textarea
              aria-label="Client email, deck text, script, or notes"
              value={pastedText}
              onChange={(event) => {
                setPastedText(event.target.value);
                setError(null);
              }}
              rows={8}
              className="w-full border border-card-border bg-black/35 px-4 py-3 text-sm leading-relaxed text-steel placeholder:text-muted focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              placeholder="Client email, deck text, script, notes, deliverables, dates, logistics, or budget hints."
            />
            <button
              type="button"
              onClick={() => void runIntake([], pastedText)}
              disabled={pastedText.trim().length < 10}
              className="bg-steel px-4 py-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black disabled:opacity-50"
            >
              Build the estimate
            </button>
          </div>
        </details>
      ) : null}

      {takingNewJob ? (
        <details className="border border-card-border bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel hover:bg-black/10">
            <PencilMark className="h-4 w-4 shrink-0 text-chrome" />
            Add details yourself
          </summary>
          <div className="grid gap-6 border-t border-card-border p-5 lg:grid-cols-2">
            <DetailSection title="Project classification">
              <Field label="Working title" helperKey="title">
                <input
                  type="text"
                  value={fields.title}
                  onChange={(event) => setField("title", event.target.value)}
                  className={inputClasses}
                />
              </Field>
              <Field label="Project Type" helperKey="projectType">
                <select
                  value={fields.projectType}
                  onChange={(event) =>
                    setField("projectType", event.target.value)
                  }
                  className={inputClasses + " appearance-none cursor-pointer"}
                >
                  <option value="">Select :</option>
                  {PROJECT_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Client / Brand" helperKey="clientName">
                  <input
                    type="text"
                    value={fields.clientName}
                    onChange={(event) =>
                      setField("clientName", event.target.value)
                    }
                    className={inputClasses}
                  />
                </Field>
                <Field label="Agency" helperKey="agency">
                  <input
                    type="text"
                    value={fields.agency}
                    onChange={(event) => setField("agency", event.target.value)}
                    className={inputClasses}
                  />
                </Field>
              </div>
            </DetailSection>

            <DetailSection title="Primary contact">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="block">
                  <ProjectPersonSearchField
                    id="primaryContactName"
                    label="Name"
                    value={fields.primaryContactName}
                    selected={selectedPrimaryContact}
                    onChange={(value) => {
                      setField("primaryContactName", value);
                      if (
                        selectedPrimaryContact &&
                        value !== selectedPrimaryContact.displayName
                      ) {
                        setSelectedPrimaryContact(null);
                      }
                    }}
                    onSelect={(person) => {
                      setSelectedPrimaryContact(person);
                      setFields((current) => ({
                        ...current,
                        primaryContactName: person.displayName,
                        primaryContactEmail: person.primaryEmail ?? "",
                        primaryContactPhone: person.phoneMobile ?? "",
                      }));
                    }}
                    onUnlink={() => setSelectedPrimaryContact(null)}
                    inputClassName={inputClasses}
                    labelClassName={labelText}
                  />
                  {INTAKE_FIELD_HELP.primaryContactName && (
                    <p className={helpText}>
                      {INTAKE_FIELD_HELP.primaryContactName}
                    </p>
                  )}
                </div>
                <Field label="Email" helperKey="primaryContactEmail">
                  <input
                    type="email"
                    value={fields.primaryContactEmail}
                    onChange={(event) =>
                      setField("primaryContactEmail", event.target.value)
                    }
                    className={inputClasses}
                  />
                </Field>
              </div>
              <Field label="Phone" helperKey="primaryContactPhone">
                <input
                  type="tel"
                  value={fields.primaryContactPhone}
                  onChange={(event) =>
                    setField("primaryContactPhone", event.target.value)
                  }
                  className={inputClasses}
                />
              </Field>
            </DetailSection>

            <DetailSection title="Timeline and stage">
              <Field label="Intake Stage" helperKey="intakeStage">
                <select
                  value={fields.intakeStage}
                  onChange={(event) =>
                    setField("intakeStage", event.target.value)
                  }
                  className={inputClasses + " appearance-none cursor-pointer"}
                >
                  <option value="">Select :</option>
                  {INTAKE_STAGE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}: {option.description}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Proposal Due Date" helperKey="proposalDueDate">
                  <AdminDateInput
                    value={fields.proposalDueDate}
                    onChange={(event) =>
                      setField("proposalDueDate", event.target.value)
                    }
                    containerClassName="mt-1"
                    className={dateInputClasses}
                  />
                </Field>
                <Field
                  label="Schedule Flexibility"
                  helperKey="scheduleFlexibility"
                >
                  <select
                    value={fields.scheduleFlexibility}
                    onChange={(event) =>
                      setField("scheduleFlexibility", event.target.value)
                    }
                    className={inputClasses + " appearance-none cursor-pointer"}
                  >
                    <option value="">Select :</option>
                    {SCHEDULE_FLEXIBILITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}: {option.description}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Target Shoot Start" helperKey="targetStartDate">
                  <AdminDateInput
                    value={fields.targetStartDate}
                    onChange={(event) =>
                      setField("targetStartDate", event.target.value)
                    }
                    containerClassName="mt-1"
                    className={dateInputClasses}
                  />
                </Field>
                <Field label="Target Shoot End" helperKey="targetEndDate">
                  <AdminDateInput
                    value={fields.targetEndDate}
                    onChange={(event) =>
                      setField("targetEndDate", event.target.value)
                    }
                    containerClassName="mt-1"
                    className={dateInputClasses}
                  />
                </Field>
              </div>
              <Field label="Delivery Deadline" helperKey="deliveryDeadline">
                <AdminDateInput
                  value={fields.deliveryDeadline}
                  onChange={(event) =>
                    setField("deliveryDeadline", event.target.value)
                  }
                  containerClassName="mt-1"
                  className={dateInputClasses}
                />
              </Field>
            </DetailSection>

            <DetailSection title="Budget range">
              <p className={helpText}>{INTAKE_FIELD_HELP.budgetRange}</p>
              <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                <Field label="Budget Range: Min ($)" helperKey="">
                  <input
                    {...MONEY_INPUT_PROPS}
                    min="0"
                    value={fields.budgetRangeMin}
                    onChange={(event) =>
                      setField("budgetRangeMin", event.target.value)
                    }
                    className={inputClasses}
                  />
                </Field>
                <Field label="Budget Range: Max ($)" helperKey="">
                  <input
                    {...MONEY_INPUT_PROPS}
                    min="0"
                    value={fields.budgetRangeMax}
                    onChange={(event) =>
                      setField("budgetRangeMax", event.target.value)
                    }
                    className={inputClasses}
                  />
                </Field>
              </div>
            </DetailSection>
          </div>
        </details>
      ) : null}
    </AdminPaperPage>
  );
}
