"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

/**
 * One bulk-import card: pick a CSV, upload it, read the per-row report.
 *
 * Deliberately shows the problems and not the successes. A producer who
 * uploads 480 vendors does not want 480 green lines; they want the 3 rows
 * that did not land, with the spreadsheet line number, so they can fix those
 * lines and upload the same file again. Re-uploading is safe: the importer
 * matches on a stable key, so rows that already landed are updated in place
 * rather than duplicated.
 */

interface ImportProblem {
  line: number;
  name: string | null;
  status: "invalid" | "duplicate" | "failed";
  message?: string;
}

interface ImportReport {
  kind: string;
  created: number;
  updated: number;
  invalid: number;
  duplicate: number;
  failed: number;
  problems: ImportProblem[];
  problemsTruncated: boolean;
  ignoredColumns: string[];
}

interface BulkImportCardProps {
  /** API path segment: "vendors", "locations", "clients" or "gear". */
  kind: "vendors" | "locations" | "clients" | "gear";
  title: string;
  /** What this import is for, in the producer's terms. */
  summary: string;
  /** Column names the parser understands, shown so the file can be checked first. */
  recognizedColumns: string;
}

export default function BulkImportCard({
  kind,
  title,
  summary,
  recognizedColumns,
}: BulkImportCardProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so re-selecting the same file fires onChange again. Re-uploading
    // the same file is the expected fix-and-retry loop here.
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setReport(null);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/admin/import/${kind}`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The import did not complete. Try again."),
        );
      }
      setReport((await res.json()) as ImportReport);
      router.refresh();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The import did not complete. Try again."),
      );
    } finally {
      setUploading(false);
    }
  }

  const problemCount = report
    ? report.invalid + report.duplicate + report.failed
    : 0;

  return (
    <section className="rounded-md border border-card-border p-5">
      <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-chrome">{summary}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        Columns it reads: {recognizedColumns}. Order does not matter, extra
        columns are ignored, and uploading the same file twice updates rows
        instead of duplicating them.
      </p>

      <div className="mt-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          onChange={handleFileChange}
          // sr-only keeps the input in the accessibility tree while hiding it
          // visually; Tailwind's `hidden` would remove it from a11y entirely.
          className="sr-only"
          aria-label={`Import ${kind} CSV`}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center justify-center rounded-md border border-card-border bg-black px-4 py-2 text-sm font-medium text-steel transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {uploading ? "Importing…" : "Upload CSV"}
        </button>
      </div>

      {report ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-steel">
            {report.created.toLocaleString()} added,{" "}
            {report.updated.toLocaleString()} updated
            {problemCount > 0
              ? `, ${problemCount.toLocaleString()} not imported`
              : ""}
            .
          </p>

          {report.ignoredColumns.length > 0 ? (
            <p className="text-xs text-muted">
              Columns not read: {report.ignoredColumns.join(", ")}.
            </p>
          ) : null}

          {report.problems.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[24rem] text-left text-xs">
                <thead>
                  <tr className="text-muted">
                    <th scope="col" className="py-1 pr-3 font-normal">
                      Line
                    </th>
                    <th scope="col" className="py-1 pr-3 font-normal">
                      Row
                    </th>
                    <th scope="col" className="py-1 font-normal">
                      Why it was skipped
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.problems.map((problem) => (
                    <tr
                      key={`${problem.line}-${problem.status}`}
                      className="border-t border-card-border"
                    >
                      <td className="py-1 pr-3 text-muted">{problem.line}</td>
                      <td className="py-1 pr-3 text-chrome">
                        {problem.name ?? "(no name)"}
                      </td>
                      <td className="py-1 text-chrome">
                        {problem.message ?? problem.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.problemsTruncated ? (
                <p className="mt-2 text-xs text-muted">
                  Only the first {report.problems.length} problems are listed.
                </p>
              ) : null}
              <p className="mt-2 text-xs text-muted">
                Fix these lines in your spreadsheet and upload the whole file
                again. Rows that already imported will not be duplicated.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 text-xs text-red-400">Import failed: {error}</p>
      ) : null}
    </section>
  );
}
