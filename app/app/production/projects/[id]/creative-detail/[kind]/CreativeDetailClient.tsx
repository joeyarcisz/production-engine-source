"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Baselined at the
   eslint-plugin-react-hooks 7.1.1 upgrade. See eslint.config.mjs. Do not add
   new violations; remove this line once these loaders are migrated. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import LocalResourceLink from "@/components/admin/LocalResourceLink";
import { adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import {
  CREATIVE_DETAIL_TITLES,
  creativeTabHref,
  type CreativeDetailKind,
} from "../kinds";

interface ReferenceItem {
  id: string;
  title: string;
  category: string;
  description: string | null;
  sourceAttribution: string | null;
  fileUrl: string | null;
  externalUrl: string | null;
  fileType: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface ShotListSummary {
  id: string;
  projectId: string;
  title: string;
  sceneNumber: string | null;
  description: string | null;
  scheduleDayId: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { shots: number };
}

interface CreativeShot {
  id: string;
  shotNumber: string;
  description: string;
  imageUrl: string | null;
  equipment: string | null;
  lighting: string | null;
  locationId: string | null;
  estimatedDuration: number | null;
}

interface ShotListDetail extends ShotListSummary {
  shots: CreativeShot[];
}

const REFERENCE_CATEGORY_LABELS: Record<string, string> = {
  REFERENCE: "Reference",
  MOOD: "Moodboard",
  SCRIPT: "Script",
  BRIEF: "Brief",
  STORYBOARD: "Storyboard",
  OTHER: "Creative note",
};

function plural(count: number, singular: string, pluralLabel = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralLabel}`;
}

function isImageType(fileType: string | null) {
  return Boolean(fileType?.startsWith("image/"));
}

function DetailLine({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 border-b border-card-border/50 py-3 text-sm sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </div>
      <div className="min-w-0 text-chrome">{value}</div>
    </div>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <div className="py-3 text-xs text-muted">{children}</div>;
}

function ResourceLink({ item }: { item: ReferenceItem }) {
  const href = item.externalUrl ?? item.fileUrl;
  if (!href) return <span className="text-muted">No link</span>;
  return (
    <LocalResourceLink
      href={href}
      target="_self"
      className="text-steel transition-colors hover:text-white"
    >
      Open
    </LocalResourceLink>
  );
}

export default function CreativeDetailClient({
  projectId,
  kind,
}: {
  projectId: string;
  kind: CreativeDetailKind;
}) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [references, setReferences] = useState<ReferenceItem[]>([]);
  const [shotLists, setShotLists] = useState<ShotListSummary[]>([]);
  const [shotListDetails, setShotListDetails] = useState<ShotListDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Same endpoints, same order, same failure handling the Creative tab used to
  // feed the drawer. Treatments and scripts are deliberately not fetched: the
  // drawer never read them.
  const loadCreativeData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    try {
      const [nextReferences, nextShotLists] = await Promise.all([
        adminJson<ReferenceItem[]>(
          `/api/production/projects/${projectId}/references`,
          { credentials: "include" },
          "Failed to load creative references",
        ),
        adminJson<ShotListSummary[]>(
          `/api/production/shotlists?projectId=${projectId}`,
          { credentials: "include" },
          "Failed to load shot lists",
        ),
      ]);

      const details = await Promise.all(
        nextShotLists.map((list) =>
          adminJson<ShotListDetail>(
            `/api/production/shotlists/${list.id}`,
            { credentials: "include" },
            "Failed to load shot list detail",
          ).catch((error) => {
            // One unreadable shot list must not blank the whole workspace. It is
            // dropped from the list below, so the reason is written where a
            // maintainer can find it rather than disappearing entirely.
            console.error("Failed to load shot list detail", error);
            return null;
          }),
        ),
      );

      setReferences(nextReferences);
      setShotLists(nextShotLists);
      setShotListDetails(details.filter((detail): detail is ShotListDetail => Boolean(detail)));
    } catch (error) {
      setLoadError(adminErrorMessage(error, "The creative workspace could not be loaded. Try again."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadCreativeData();
  }, [loadCreativeData]);

  const state = useMemo(() => {
    const refsByCategory = new Map<string, ReferenceItem[]>();
    for (const reference of references) {
      const group = refsByCategory.get(reference.category) ?? [];
      group.push(reference);
      refsByCategory.set(reference.category, group);
    }

    const scriptRefs = refsByCategory.get("SCRIPT") ?? [];
    const storyboardRefs = refsByCategory.get("STORYBOARD") ?? [];
    const moodRefs = refsByCategory.get("MOOD") ?? [];
    const visualRefs = refsByCategory.get("REFERENCE") ?? [];
    const noteRefs = [...(refsByCategory.get("BRIEF") ?? []), ...(refsByCategory.get("OTHER") ?? [])];

    const allShots = shotListDetails.flatMap((list) =>
      list.shots.map((shot) => ({ ...shot, shotList: list })),
    );
    const totalShotCount =
      allShots.length || shotLists.reduce((sum, list) => sum + (list._count?.shots ?? 0), 0);
    const storyboardShotCount = allShots.filter((shot) => Boolean(shot.imageUrl)).length;
    const uncoveredShotCount = Math.max(0, totalShotCount - storyboardShotCount);
    const linkedShootDays = new Set(shotLists.map((list) => list.scheduleDayId).filter(Boolean)).size;
    const linkedLocations = allShots.filter((shot) => Boolean(shot.locationId)).length;
    const gearSignals = allShots.filter((shot) => Boolean(shot.equipment || shot.lighting)).length;

    const referenceSet =
      kind === "script" ? scriptRefs :
      kind === "storyboard" ? storyboardRefs :
      kind === "moodboards" ? moodRefs :
      kind === "notes" || kind === "client_feedback" ? noteRefs :
      visualRefs;

    const frames = [
      ...storyboardRefs
        .filter((item) => item.fileUrl && isImageType(item.fileType))
        .map((item) => ({ key: `reference-${item.id}`, fileUrl: item.fileUrl, title: item.title })),
      ...allShots
        .filter((shot) => Boolean(shot.imageUrl))
        .map((shot) => ({
          key: `shot-${shot.id}`,
          fileUrl: shot.imageUrl,
          title: `${shot.shotNumber} ${shot.description}`,
        })),
    ].slice(0, 12);

    return {
      storyboardRefs,
      referenceSet,
      frames,
      totalShotCount,
      storyboardShotCount,
      uncoveredShotCount,
      linkedShootDays,
      linkedLocations,
      gearSignals,
    };
  }, [kind, references, shotListDetails, shotLists]);

  const handleDeleteReference = useCallback(
    async (refId: string) => {
      if (!await confirm({ message: "Delete this creative reference?", destructive: true })) return;
      const response = await fetch(`/api/production/projects/${projectId}/references/${refId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (response.ok) {
        setReferences((current) => current.filter((reference) => reference.id !== refId));
      } else {
        setLoadError("The reference could not be deleted. Try again.");
      }
    },
    [confirm, projectId],
  );

  return (
    <AdminPaperPage>
      {ConfirmDialogEl}

      <header className="flex items-start justify-between gap-4 border-b border-card-border pb-4">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Creative Detail
          </div>
          <h1 className="mt-1 text-lg font-semibold uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {CREATIVE_DETAIL_TITLES[kind]}
          </h1>
        </div>
        <Link
          href={creativeTabHref(projectId)}
          className="shrink-0 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
        >
          Back to Creative
        </Link>
      </header>

      {loadError ? (
        <div className="border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {loadError}
        </div>
      ) : null}

      {loading ? <p className="text-xs text-muted">Loading...</p> : null}

      {kind === "shot_list" ? (
        <section>
          <DetailLine label="Shots" value={plural(state.totalShotCount, "planned shot")} />
          <DetailLine
            label="Storyboard coverage"
            value={`${state.storyboardShotCount} covered / ${state.uncoveredShotCount} missing`}
          />
          <DetailLine label="Linked to schedule" value={plural(state.linkedShootDays, "linked shoot day")} />
          <DetailLine label="Linked to locations" value={plural(state.linkedLocations, "linked location")} />
          <DetailLine label="Linked to gear" value={plural(state.gearSignals, "shot with gear or lighting note")} />
          {shotLists.length === 0 ? (
            <EmptyLine>No shot lists yet.</EmptyLine>
          ) : (
            <div className="mt-4 divide-y divide-card-border/50 border-y border-card-border/50">
              {shotLists.map((list) => (
                <div key={list.id} className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_80px]">
                  <div className="min-w-0">
                    <div className="truncate text-white">{list.title}</div>
                    <div className="text-xs text-muted">
                      {plural(list._count?.shots ?? 0, "shot")} · {list.scheduleDayId ? "linked to schedule" : "not scheduled"}
                    </div>
                  </div>
                  <Link
                    href={`/app/production/projects/${projectId}/shotlists/${list.id}`}
                    className="text-steel hover:text-white"
                  >
                    Open
                  </Link>
                </div>
              ))}
            </div>
          )}
          <Link
            href={`/app/production/projects/${projectId}/shotlists/new`}
            className="mt-4 inline-flex text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
          >
            Add shot list
          </Link>
        </section>
      ) : null}

      {kind === "storyboard" ? (
        <section>
          <DetailLine
            label="Frames"
            value={plural(state.storyboardRefs.length + state.storyboardShotCount, "frame")}
          />
          <DetailLine label="Linked shots" value={plural(state.storyboardShotCount, "shot with frame")} />
          <DetailLine label="Shoot days" value={plural(state.linkedShootDays, "linked shoot day")} />
          <DetailLine
            label="Missing shots"
            value={
              state.uncoveredShotCount > 0
                ? `${state.uncoveredShotCount} shots not storyboarded`
                : "No gaps visible"
            }
          />
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {state.frames.map((frame) => (
              <div key={frame.key} className="overflow-hidden bg-card-border/25">
                {frame.fileUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={frame.fileUrl} alt={frame.title} className="h-28 w-full object-cover" />
                ) : null}
                <div className="p-2 text-[11px] text-chrome">{frame.title}</div>
              </div>
            ))}
          </div>
          {state.storyboardRefs.length + state.storyboardShotCount === 0 ? (
            <EmptyLine>No storyboard frames attached.</EmptyLine>
          ) : null}
        </section>
      ) : null}

      {kind !== "shot_list" && kind !== "storyboard" ? (
        <section>
          <DetailLine
            label="Count"
            value={plural(
              state.referenceSet.length,
              kind === "moodboards" ? "moodboard reference" : "creative item",
            )}
          />
          <DetailLine
            label="Links"
            value={plural(
              state.referenceSet.filter((item) => item.fileUrl || item.externalUrl).length,
              "attached source",
            )}
          />
          {/*
            The drawer also carried a "Production links" line whose value was
            pure instruction ("Use moodboards to guide lighting, art, wardrobe,
            camera, and location choices", and one sibling string per kind). It
            described how the section connects to the rest of the system rather
            than rendering any project data, which NO-DASHBOARD-THEATER Rule 7
            puts in code, not in the page. The four strings are preserved here
            so nothing is lost:
              references: link references to shots, locations, lighting, and
                department notes from the shot detail workflow.
              script: use script beats to drive shots, schedule, and talent
                needs.
              moodboards: use moodboards to guide lighting, art, wardrobe,
                camera, and location choices.
              notes / client_feedback: track unresolved notes against
                treatment, script, storyboard, and shot list.
          */}
          {state.referenceSet.length === 0 ? (
            <EmptyLine>No {CREATIVE_DETAIL_TITLES[kind].toLowerCase()} added.</EmptyLine>
          ) : (
            <div className="mt-4 divide-y divide-card-border/50 border-y border-card-border/50">
              {state.referenceSet.map((item) => (
                <div key={item.id} className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_110px]">
                  <div className="min-w-0">
                    <div className="truncate text-white">{item.title}</div>
                    <div className="mt-1 text-xs text-muted">
                      {REFERENCE_CATEGORY_LABELS[item.category] ?? item.category}
                      {item.sourceAttribution ? ` · ${item.sourceAttribution}` : ""}
                    </div>
                    {item.description ? (
                      <p className="mt-1 line-clamp-2 text-xs text-chrome">{item.description}</p>
                    ) : null}
                  </div>
                  <div className="flex items-start gap-3 sm:justify-end">
                    <ResourceLink item={item} />
                    <button
                      type="button"
                      onClick={() => handleDeleteReference(item.id)}
                      className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </AdminPaperPage>
  );
}
