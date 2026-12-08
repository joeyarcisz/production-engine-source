"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import {
  parseShotListImportText,
  type ShotListImportFormat,
} from "@/lib/shot-list-import";
import {
  applyShotListTransferMetadata,
  transferMetadataFromManifestText,
} from "@/lib/shot-list-transfer";
import {
  getNextShotNumber,
  inputClasses,
  labelClasses,
  selectClasses,
} from "../shot-form-shared";

interface MediaDriveOption {
  id: string;
  label: string;
  format: string;
  capacity: string;
  cameraSource: string;
  shootDay: string | null;
  backupStatus: string;
}

/**
 * Import shots into a shot list. This was an overlay on the shot list page
 * until phase M2; it now serves the import route, so the producer reaches it
 * by navigation and the back button returns them to the list.
 */
export default function ShotImportForm({
  shotListId,
  projectId,
  backHref,
  lastShotNumber,
}: {
  shotListId: string;
  projectId: string;
  backHref: string;
  lastShotNumber: string | null;
}) {
  const router = useRouter();
  const [rawText, setRawText] = useState("");
  const { rows: parsedRows, format: importFormat } = useMemo(
    () => parseShotListImportText(rawText),
    [rawText],
  );
  const [sourceLabel, setSourceLabel] = useState("");
  const [transferId, setTransferId] = useState("");
  const [destinationDriveId, setDestinationDriveId] = useState("");
  const [destinationLabel, setDestinationLabel] = useState("");
  const [mediaDrives, setMediaDrives] = useState<MediaDriveOption[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(true);
  const [drivesError, setDrivesError] = useState("");
  const [driveLoadAttempt, setDriveLoadAttempt] = useState(0);
  const [selectedSourceRoot, setSelectedSourceRoot] = useState("");
  const [selectedSourceFileCount, setSelectedSourceFileCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceFolderInputRef = useRef<HTMLInputElement>(null);
  const transferManifestInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/production/projects/${projectId}/media/drives`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "The project's drives could not be loaded."));
        }
        const data: unknown = await res.json();
        if (!Array.isArray(data)) {
          throw new ApiMessageError("The project's drives could not be read.");
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setMediaDrives(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setDrivesError(displayErrorMessage(err, "The project's drives could not be loaded."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDrives(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, driveLoadAttempt]);

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setRawText(String(ev.target?.result ?? ""));
      setError("");
    };
    reader.onerror = () => setError("This file could not be read. Choose it again, or paste the shot data below.");
    reader.onabort = () => setError("File reading was interrupted. Choose the file again, or paste the shot data below.");
    reader.readAsText(file);
  }

  function handleSourceFolderSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    setSelectedSourceFileCount(files.length);
    const firstRelativePath = files[0]?.webkitRelativePath;
    setSelectedSourceRoot(firstRelativePath ? firstRelativePath.split("/")[0] : "");
  }

  function handleTransferManifestUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const metadata = transferMetadataFromManifestText(String(ev.target?.result ?? ""));
      if (!metadata) {
        setError("Transfer manifest could not be read.");
        return;
      }
      setError("");
      setTransferId(metadata.transferId ?? "");
      setSourceLabel(metadata.sourceLabel ?? "");
      setDestinationDriveId("");
      setDestinationLabel(metadata.destinationLabel ?? "");
      setSelectedSourceRoot(metadata.selectedSourceRoot ?? "");
      setSelectedSourceFileCount(metadata.selectedSourceFileCount ?? 0);
    };
    reader.onerror = () => setError("The transfer manifest could not be read. You can still import shots without it.");
    reader.readAsText(file);
  }

  async function handleImport() {
    if (importing || parsedRows.length === 0 || parsedRows.length > 500) return;
    setError("");
    setImporting(true);

    // Determine starting shot number
    const lastNum = lastShotNumber ?? "0";

    let currentNum = lastNum;
    const selectedDriveForImport = mediaDrives.find((drive) => drive.id === destinationDriveId);
    const resolvedDestinationLabelForImport =
      selectedDriveForImport
        ? `${selectedDriveForImport.label} (${selectedDriveForImport.cameraSource}, ${selectedDriveForImport.backupStatus})`
        : destinationLabel.trim();
    const rowsWithTransferMetadata = applyShotListTransferMetadata(parsedRows, {
      transferId,
      sourceLabel,
      selectedSourceRoot,
      selectedSourceFileCount,
      destinationLabel: resolvedDestinationLabelForImport,
    });

    const requestRows = [];

    for (const row of rowsWithTransferMetadata) {
      if (!row.description && !row.shotNumber) continue;

      // Auto-assign shot number if missing
      if (!row.shotNumber) {
        currentNum = getNextShotNumber(currentNum);
      } else {
        currentNum = row.shotNumber;
      }

      const body = {
        shotNumber: currentNum,
        description: row.description || "(no description)",
        size: row.size || null,
        movement: row.movement || null,
        angle: row.angle || null,
        lens: row.lens || null,
        frameRate: row.frameRate || null,
        equipment: row.equipment || null,
        lighting: row.lighting || null,
        notes: row.notes || null,
        ingestStatus: row.ingestStatus || undefined,
        sourceLabel: row.sourceLabel || null,
        fileCount: row.fileCount ?? null,
        missingMedia: row.missingMedia ?? false,
        ingestNotes: row.ingestNotes || null,
        completed: row.completed ?? false,
      };

      requestRows.push(body);
    }

    try {
      const res = await fetch(`/api/production/shotlists/${shotListId}/shots/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shots: requestRows }),
      });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The shots could not be imported. Try again."));
      }
      await res.json();
    } catch (err) {
      setError(displayErrorMessage(err, "The shots could not be imported. Try again."));
      setImporting(false);
      return;
    }

    setImporting(false);
    router.push(backHref);
    router.refresh();
  }

  const selectedDrive = mediaDrives.find((drive) => drive.id === destinationDriveId);
  const resolvedDestinationLabel =
    selectedDrive
      ? `${selectedDrive.label} (${selectedDrive.cameraSource}, ${selectedDrive.backupStatus})`
      : destinationLabel.trim();
  const resolvedSourceLabel = sourceLabel.trim();
  const stagedRows = applyShotListTransferMetadata(parsedRows, {
    transferId,
    sourceLabel,
    selectedSourceRoot,
    selectedSourceFileCount,
    destinationLabel: resolvedDestinationLabel,
  });
  const previewRows = stagedRows.slice(0, 5);
  const importSourceLabel: Partial<Record<ShotListImportFormat, string>> = {
    "capture-pack-json": "capture pack",
    "checklist-json": "checklist",
    "shot-json": "shot JSON",
  };

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Import Shots
        </h2>
      </div>

      <div className="dashboard-card-body">
        <p id="shot-import-guide" className="text-sm text-muted leading-relaxed mb-5">
          Paste a CSV table or upload a CSV or JSON shot list, then review the preview before importing.
          Import up to 500 shots at a time. This adds shots to the current list and returns you to it.
        </p>
        <div className="space-y-5">
          {/* File upload */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white hover:border-steel px-4 py-2 rounded transition-colors font-[family-name:var(--font-heading)]"
            >
              Upload CSV/JSON
            </button>
            <span className="text-muted text-xs">or paste below</span>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Import file"
              accept=".csv,.tsv,.txt,.json,application/json"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>

          <div>
            <label htmlFor="shot-list-detail-client-csv-data" className={labelClasses}>1. Add your shot data</label>
            <textarea id="shot-list-detail-client-csv-data"
              value={rawText}
              onChange={(e) => { setRawText(e.target.value); setError(""); }}
              rows={8}
              aria-describedby="shot-import-guide shot-import-format-help"
              className={inputClasses + " font-mono text-xs"}
              placeholder={`shot,description,size,movement,status\n1,Wide establishing shot of location,WS,Static,open\n2,Medium shot of subject approaching,MS,Dolly,captured`}
            />
            <p id="shot-import-format-help" className="mt-2 text-xs text-muted leading-relaxed">
              For CSV, start with a header such as shot,description. Shot numbers can be left blank to continue the list&apos;s numbering.
            </p>
          </div>

          {rawText.trim() && parsedRows.length === 0 && (
            <p role="alert" className="text-sm text-red-400 leading-relaxed">
              No shots were recognized. Check that your CSV has a description column and at least one shot row, or use a valid shot-list JSON export. Your text is still here to correct.
            </p>
          )}
          {parsedRows.length > 500 && (
            <p role="alert" className="text-sm text-red-400 leading-relaxed">
              This list contains {parsedRows.length} shots. Import up to 500 shots at a time by splitting it into smaller batches.
            </p>
          )}

          {parsedRows.length > 0 && (
            <div>
              <p className={labelClasses}>
                2. Review the preview ({parsedRows.length} shot{parsedRows.length !== 1 ? "s" : ""} detected
                {importSourceLabel[importFormat]
                  ? ` from ${importSourceLabel[importFormat]}`
                  : ""}
                {parsedRows.length > 5 ? `, showing first 5` : ""})
              </p>
              <div className="overflow-x-auto border border-card-border rounded">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-card-border bg-black/30">
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Shot #</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Description</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Size</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Movement</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Status</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-muted font-normal uppercase tracking-widest text-[10px] font-[family-name:var(--font-heading)]">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, i) => (
                      <tr key={i} className="border-b border-card-border/40">
                        <td className="px-2 py-1.5 text-steel">{row.shotNumber || "auto"}</td>
                        <td className="px-2 py-1.5 text-white max-w-[200px] truncate">{row.description || ""}</td>
                        <td className="px-2 py-1.5 text-muted">{row.size || ""}</td>
                        <td className="px-2 py-1.5 text-muted">{row.movement || ""}</td>
                        <td className="px-2 py-1.5 text-muted">{row.completed ? "captured" : "open"}</td>
                        <td className="px-2 py-1.5 text-muted max-w-[160px] truncate">
                          {row.sourceLabel || resolvedSourceLabel || ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(resolvedSourceLabel || transferId || selectedSourceRoot || resolvedDestinationLabel) && (
                <p className="text-xs text-muted mt-2">
                  {[
                    resolvedSourceLabel ? `Source: ${resolvedSourceLabel}` : null,
                    transferId ? `Transfer: ${transferId}` : null,
                    selectedSourceRoot ? `Folder: ${selectedSourceRoot}` : null,
                    selectedSourceFileCount > 0 ? `Files: ${selectedSourceFileCount}` : null,
                    resolvedDestinationLabel ? `Destination: ${resolvedDestinationLabel}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          )}

          <details className="border-y border-card-border py-4">
            <summary className="cursor-pointer text-sm text-steel focus-visible:outline focus-visible:outline-2 focus-visible:outline-steel">
              Media tracking (optional)
            </summary>
            <p className="my-3 text-sm text-muted leading-relaxed">
              Skip this when planning shots before a shoot. After filming, you can record the source card and destination alongside the shots.
              Selecting a folder records its name and file count; it does not copy or upload footage.
            </p>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="shot-list-import-source-label" className={labelClasses}>
                Source/Card
              </label>
              <input
                id="shot-list-import-source-label"
                value={sourceLabel}
                onChange={(e) => setSourceLabel(e.target.value)}
                className={inputClasses}
                placeholder="A-CAM Card 01"
              />
            </div>
            <div>
              <label htmlFor="shot-list-import-destination-drive" className={labelClasses}>
                Destination Drive
              </label>
              <select
                id="shot-list-import-destination-drive"
                value={destinationDriveId}
                onChange={(e) => setDestinationDriveId(e.target.value)}
                className={selectClasses}
                disabled={loadingDrives}
              >
                <option value="">
                  {loadingDrives
                    ? "Loading drives..."
                    : drivesError
                    ? "Drives unavailable; use a manual destination"
                    : mediaDrives.length > 0
                    ? "Manual destination"
                    : "No drives tracked"}
                </option>
                {mediaDrives.map((drive) => (
                  <option key={drive.id} value={drive.id}>
                    {drive.label} · {drive.cameraSource} · {drive.backupStatus}
                  </option>
                ))}
              </select>
            </div>
            {drivesError && (
              <div role="alert" className="md:col-span-2 text-sm text-muted leading-relaxed">
                <p>{drivesError} Enter a destination folder manually, retry, or leave media tracking blank.</p>
                <button
                  type="button"
                  onClick={() => {
                    setDrivesError("");
                    setLoadingDrives(true);
                    setDriveLoadAttempt((attempt) => attempt + 1);
                  }}
                  className="mt-2 text-steel underline underline-offset-4"
                >
                  Retry loading drives
                </button>
              </div>
            )}
            {!destinationDriveId && (
              <div className="md:col-span-2">
                <label htmlFor="shot-list-import-destination-label" className={labelClasses}>
                  Destination Folder
                </label>
                <input
                  id="shot-list-import-destination-label"
                  value={destinationLabel}
                  onChange={(e) => setDestinationLabel(e.target.value)}
                  className={inputClasses}
                  placeholder="Primary RAID / Project / Day 01"
                />
              </div>
            )}
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => sourceFolderInputRef.current?.click()}
                className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white hover:border-steel px-4 py-2 rounded transition-colors font-[family-name:var(--font-heading)]"
              >
                Select Source Folder
              </button>
              <button
                type="button"
                onClick={() => transferManifestInputRef.current?.click()}
                className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white hover:border-steel px-4 py-2 rounded transition-colors font-[family-name:var(--font-heading)]"
              >
                Upload Transfer Manifest
              </button>
              <input
                ref={sourceFolderInputRef}
                type="file"
                aria-label="Source folder"
                multiple
                onChange={handleSourceFolderSelect}
                className="hidden"
                {...{ webkitdirectory: "", directory: "" }}
              />
              <input
                ref={transferManifestInputRef}
                type="file"
                aria-label="Transfer manifest"
                accept=".json,application/json"
                onChange={handleTransferManifestUpload}
                className="hidden"
              />
              <span className="text-xs text-muted">
                {selectedSourceRoot
                  ? `${selectedSourceRoot} · ${selectedSourceFileCount} file${selectedSourceFileCount !== 1 ? "s" : ""}`
                  : "No source folder selected"}
              </span>
            </div>
          </div>

          </details>

          {error && (
            <p role="alert" className="text-red-400 text-sm leading-relaxed">
              {error}
              {" Your shot data and media notes are still here."}
            </p>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleImport}
              disabled={parsedRows.length === 0 || parsedRows.length > 500 || importing}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-40 font-[family-name:var(--font-heading)]"
            >
              {importing
                ? "Importing..."
                : `Import ${parsedRows.length} Shot${parsedRows.length !== 1 ? "s" : ""}`}
            </button>
            <Link
              href={backHref}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
