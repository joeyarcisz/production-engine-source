"use client";

import { useEffect, useState } from "react";
import { adminJson, adminErrorMessage } from "@/lib/admin-fetch";

interface DiffLine {
  op: "equal" | "add" | "remove";
  text: string;
}

interface DiffResponse {
  a: { id: string; version: number };
  b: { id: string; version: number };
  diff: DiffLine[];
}

interface ScriptDiffModalProps {
  projectId: string;
  aId: string;
  bId: string;
  aVersion: number;
  bVersion: number;
  onClose: () => void;
}

export default function ScriptDiffModal({
  projectId,
  aId,
  bId,
  aVersion,
  bVersion,
  onClose,
}: ScriptDiffModalProps) {
  const [data, setData] = useState<DiffResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await adminJson<DiffResponse>(
          `/api/production/projects/${projectId}/scripts/compare`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ aId, bId }),
          },
          "The comparison could not be loaded. Try again.",
        );
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) {
          setError(
            adminErrorMessage(err, "The comparison could not be loaded. Try again."),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, aId, bId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex h-[80vh] w-full max-w-4xl flex-col border border-card-border bg-card">
        <header className="flex items-center justify-between border-b border-card-border px-4 py-3">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.2em] text-white">
            v{aVersion} vs v{bVersion}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 text-[11px] uppercase tracking-[0.2em] text-chrome hover:text-white font-[family-name:var(--font-heading)]"
          >
            Close
          </button>
        </header>

        <div className="flex-1 overflow-auto px-4 py-3">
          {error ? (
            <p className="text-xs text-amber-100">{error}</p>
          ) : !data ? (
            <p className="text-xs text-muted">Loading diff…</p>
          ) : (
            <pre className="text-[12px] leading-relaxed font-mono whitespace-pre-wrap">
              {data.diff.map((line, i) => (
                <span
                  key={i}
                  className={
                    line.op === "add"
                      ? "block bg-[#3b654d]/12 text-[#3b654d]"
                      : line.op === "remove"
                      ? "block bg-rose-500/[0.12] text-rose-100"
                      : "block text-chrome"
                  }
                >
                  {line.op === "add" ? "+ " : line.op === "remove" ? "- " : "  "}
                  {line.text || " "}
                </span>
              ))}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
