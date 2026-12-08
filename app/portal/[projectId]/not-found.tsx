"use client";

/**
 * Portal-scoped 404. Without this, a bad path under `/portal/[projectId]/...`
 * falls through to `app/not-found.tsx` and renders the marketing chrome,
 * which is confusing for a signed-in client. This file keeps the visitor
 * inside the portal shell and points them back to the project home.
 *
 * `useParams` lets us reconstruct `/portal/[projectId]` so the primary CTA
 * lands on the same project the visitor was already in. If the param is
 * missing (shouldn't happen at this segment, but Next.js types it as
 * optional), we fall back to the portal index.
 *
 * Mirrors the top-bar treatment from `PortalProjectClient.tsx` so the
 * chrome stays consistent across portal surfaces.
 *
 * Next.js renders a segment's not-found.tsx with no data fetch of its own
 * and no props to carry a resolved brand into, so this keeps the neutral
 * "Client Portal" wordmark rather than guessing which workspace's client hit
 * the bad link.
 */
import Link from "next/link";
import { useParams } from "next/navigation";

export default function PortalProjectNotFound() {
  const params = useParams<{ projectId?: string }>();
  const projectHref = params?.projectId
    ? `/portal/${params.projectId}`
    : "/portal";

  return (
    <div className="min-h-screen bg-black flex flex-col">
      <div className="flex justify-between items-center px-6 py-4 border-b border-[#1a1a1a]">
        <span className="font-[family-name:var(--font-heading)] text-[10px] font-bold tracking-[0.12em] uppercase text-white">
          Client Portal
        </span>
        <Link
          href="/portal"
          className="text-[9px] uppercase tracking-widest text-muted hover:text-white transition-colors"
        >
          All projects
        </Link>
      </div>

      <main id="main-content" className="flex-1 flex items-center justify-center px-6">
        <div className="text-center max-w-md">
          <p className="font-[family-name:var(--font-heading)] text-[8rem] sm:text-[10rem] font-bold uppercase leading-none text-steel/20">
            404
          </p>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl font-bold uppercase tracking-wider text-white -mt-4 mb-4">
            Not Found in This Project
          </h1>
          <p className="text-muted text-sm sm:text-base leading-relaxed mb-10">
            This page is not part of the project portal. It may have been
            moved, or the link you followed is out of date.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href={projectHref}
              className="bg-steel text-black px-8 py-3.5 text-sm uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors"
            >
              Back to Project
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
