"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props effects are kept
   VERBATIM; PE's stricter compiler rule flags the pattern. */

/**
 * Client logo management strip on the Production Book.
 *
 * Renders the current logo (or a placeholder), with a description of
 * where the logo gets used, a Remove action, and a FileUpload dropzone
 * for upload / replace.
 *
 * Backed by:
 *   - PATCH /api/production/projects/[id] (clientLogoUrl field)
 *   - /api/production/projects/upload/logo (the upload endpoint, same
 *     one the Overview tab already uses).
 *
 * On success the page is refreshed so any future cover render + any
 * exports that compose the logo into call sheets / book PDFs pick up
 * the new value.
 */

import { useEffect, useState } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import FileUpload from "@/components/admin/FileUpload";
import { trimImageBorders } from "@/lib/trim-image";

interface ProductionBookLogoManagerProps {
  projectId: string;
  clientName: string | null;
  initialLogoUrl: string | null;
}

export default function ProductionBookLogoManager({
  projectId,
  clientName,
  initialLogoUrl,
}: ProductionBookLogoManagerProps) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [logoUrl, setLogoUrl] = useState<string | null>(initialLogoUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLogoUrl(initialLogoUrl);
  }, [initialLogoUrl]);

  async function persist(newUrl: string | null) {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/production/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ clientLogoUrl: newUrl }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The logo could not be saved. Try again."));
      setLogoUrl(newUrl);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The logo could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="grid grid-cols-1 items-start gap-5 border-b border-card-border py-7 lg:grid-cols-[7rem_1fr_minmax(16rem,22rem)]">
      <div className="flex h-16 w-28 items-center justify-center overflow-hidden border border-card-border bg-black/60">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt={`${clientName ?? "Client"} logo`}
            className="max-h-full max-w-full object-contain p-2"
          />
        ) : (
          <span className="px-2 text-center font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.2em] text-muted">
            No Logo
          </span>
        )}
      </div>
      <div>
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-muted">
          Client Logo
        </p>
        <p className="mt-1 text-[12px] text-muted">
          Used on call sheets and production book exports.
        </p>
        {logoUrl && !closed ? (
          <button
            type="button"
            onClick={() => persist(null)}
            disabled={saving}
            className="mt-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50"
          >
            Remove logo
          </button>
        ) : null}
        {saving ? (
          <p className="mt-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-muted">
            Saving...
          </p>
        ) : null}
        {error ? <p className="mt-2 text-xs text-red-400">{error}</p> : null}
      </div>
      {closed ? null : (
        <FileUpload
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          maxSizeMB={4}
          label={logoUrl ? "Replace logo" : "Upload logo"}
          handleUploadUrl="/api/production/projects/upload/logo"
          preprocess={trimImageBorders}
          onUpload={(result) => persist(result.url)}
        />
      )}
    </section>
  );
}
