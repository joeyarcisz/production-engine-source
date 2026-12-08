import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveShotListShareToken } from "@/lib/public-tokens";
import { isShareExpired } from "@/lib/share-tokens";
import {
  PrintDocShell,
  PrintTitle,
  PrintMetaGrid,
  PrintSection,
  PrintTh,
  PrintTd,
  PrintExpiredState,
} from "@/components/shared/PrintDocShell";
import { getWorkspaceBrand, sanitizeHttpsUrl } from "@/lib/tenant-branding";
import { linkedUploadPathname } from "@/lib/private-blob-paths";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Shot List",
  robots: { index: false, follow: false },
};

/**
 * One line of shot detail, drawn only when the producer filled it in.
 *
 * This is what keeps the shared list the same size it has always been. A shot
 * with nothing but a description still prints as one line; a shot somebody
 * planned properly arrives carrying the plan.
 */
function ShotDetail({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  if (!value) return null;
  return (
    <div className="mt-1 text-[11px] leading-snug text-gray-700">
      <span className="text-gray-500">{label} </span>
      <span className="whitespace-pre-wrap">{value}</span>
    </div>
  );
}

async function ShotListPublicPageInner({ shotListId }: { shotListId: string }) {
  // A closed or deleted job's link 404s (the job's deletedAt, stamped by Close
  // and by Delete). The token is left alone, so reopening the job serves it again.
  const shotList = await prisma.shotList.findFirst({
    where: { id: shotListId, project: { deletedAt: null } },
    include: {
      // PE seam: donor Project.title is Project.name here (module 3).
      project: { select: { name: true, clientName: true } },
      location: { select: { name: true } },
      shots: {
        orderBy: { sortOrder: "asc" },
        // A shot can sit at its own location, separate from the list's.
        include: { location: { select: { name: true } } },
      },
    },
  });

  if (!shotList) notFound();

  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "sl" : null;

  if (isShareExpired(shotList.shareExpiresAt)) {
    return <PrintExpiredState label="Shot List" brand={brand} />;
  }

  return (
    <PrintDocShell brand={brand} sentWithFrom={sentWithFrom}>
      <PrintTitle title="Shot List" />

      <PrintMetaGrid
        cells={[
          { label: "Production", value: shotList.project.name },
          { label: "Title", value: shotList.title },
          {
            label: "Scene",
            value: shotList.sceneNumber ? `${shotList.sceneNumber}` : null,
          },
          { label: "Location", value: shotList.location?.name ?? null },
        ]}
      />

      {shotList.description && (
        <p className="text-xs text-gray-700 leading-relaxed mt-3 whitespace-pre-wrap">
          {shotList.description}
        </p>
      )}

      <PrintSection
        title={`Shots${
          shotList.shots.length > 0 ? ` (${shotList.shots.length})` : ""
        }`}
      >
        {shotList.shots.length === 0 ? (
          <p className="max-w-2xl text-xs leading-relaxed text-gray-600">
            No shots have been added to this list yet. This page reads the
            current list every time it is opened, so shots appear here as they
            are added. A printed copy is a snapshot of the moment it was
            printed, and nothing has been withheld from this one.
          </p>
        ) : (
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-12">#</PrintTh>
                <PrintTh>Description</PrintTh>
                <PrintTh className="w-20 hidden sm:table-cell">Size</PrintTh>
                <PrintTh className="w-20 hidden sm:table-cell">Lens</PrintTh>
                <PrintTh className="w-24 hidden sm:table-cell">
                  Movement
                </PrintTh>
                <PrintTh className="w-20 hidden md:table-cell">Angle</PrintTh>
                <PrintTh className="w-16 hidden md:table-cell">FPS</PrintTh>
              </tr>
            </thead>
            <tbody>
              {shotList.shots.map((shot) => {
                // Storyboard frames are stored as URLs, and this page is public,
                // so the value goes through the same sanitizer the brand logo
                // uses rather than straight into src.
                // An uploaded frame is a same-origin link (lib/private-blob-paths.ts),
                // which the sanitizer's https-only rule would drop.
                const storyboard = linkedUploadPathname(shot.imageUrl)
                  ? shot.imageUrl
                  : sanitizeHttpsUrl(shot.imageUrl);
                // Only worth naming when it differs from the list's own
                // location, which the header already carries.
                const shotLocation =
                  shot.locationId && shot.locationId !== shotList.locationId
                    ? (shot.location?.name ?? null)
                    : null;
                return (
                  <tr key={shot.id} className="border-t border-gray-200">
                    <PrintTd className="font-heading text-base font-bold tabular-nums bg-gray-50 align-top">
                      {shot.shotNumber}
                    </PrintTd>
                    <PrintTd>
                      <div className="flex items-start gap-3">
                        {storyboard ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={storyboard}
                            alt={`Shot ${shot.shotNumber} storyboard`}
                            className="w-24 shrink-0 rounded border border-gray-300 object-cover"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="text-black">{shot.description}</div>
                          {shot.notes && (
                            <div className="text-gray-700 mt-1 whitespace-pre-wrap text-[11px]">
                              {shot.notes}
                            </div>
                          )}
                          <ShotDetail label="Location" value={shotLocation} />
                          <ShotDetail label="Equipment" value={shot.equipment} />
                          <ShotDetail label="Lighting" value={shot.lighting} />
                          <ShotDetail
                            label="Camera"
                            value={shot.cameraPlacement}
                          />
                          <ShotDetail
                            label="Blocking"
                            value={shot.blockingNotes}
                          />
                          <ShotDetail
                            label="Lighting plot"
                            value={shot.lightingPlotNotes}
                          />
                          <ShotDetail
                            label="Est. duration"
                            value={
                              shot.estimatedDuration != null
                                ? `${shot.estimatedDuration} min`
                                : null
                            }
                          />
                          <div className="sm:hidden mt-1 flex flex-wrap gap-x-3 text-[11px] text-gray-700">
                            {shot.size && (
                              <span>
                                <span className="text-gray-500">Size </span>
                                {shot.size}
                              </span>
                            )}
                            {shot.lens && (
                              <span>
                                <span className="text-gray-500">Lens </span>
                                {shot.lens}
                              </span>
                            )}
                            {shot.movement && (
                              <span>
                                <span className="text-gray-500">Movement </span>
                                {shot.movement}
                              </span>
                            )}
                            {shot.angle && (
                              <span>
                                <span className="text-gray-500">Angle </span>
                                {shot.angle}
                              </span>
                            )}
                            {shot.frameRate && (
                              <span>
                                <span className="text-gray-500">FPS </span>
                                {shot.frameRate}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </PrintTd>
                    <PrintTd className="hidden sm:table-cell text-gray-700">
                      {shot.size ?? ""}
                    </PrintTd>
                    <PrintTd className="hidden sm:table-cell text-gray-700">
                      {shot.lens ?? ""}
                    </PrintTd>
                    <PrintTd className="hidden sm:table-cell text-gray-700">
                      {shot.movement ?? ""}
                    </PrintTd>
                    <PrintTd className="hidden md:table-cell text-gray-700">
                      {shot.angle ?? ""}
                    </PrintTd>
                    <PrintTd className="hidden md:table-cell text-gray-700 tabular-nums">
                      {shot.frameRate ?? ""}
                    </PrintTd>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </PrintSection>
    </PrintDocShell>
  );
}

// PE seam: this is a session-less public surface, so runPageInTenantScope
// (which scopes off the caller's session) cannot provide the scope. The token
// itself names the tenant: resolve it unscoped via the sanctioned
// lib/public-tokens crossing, then run the donor body inside that tenant.
export default async function ShotListPublicPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveShotListShareToken(token);
  if (!resolved) notFound();
  return withTenant({ tenantId: resolved.tenantId }, () =>
    ShotListPublicPageInner({ shotListId: resolved.shotListId }),
  );
}
