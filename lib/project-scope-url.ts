export type ProjectScopeBriefCandidate = {
  id: string;
};

export type ProjectScopeReferenceCandidate = {
  title?: string | null;
  category?: string | null;
  description?: string | null;
  externalUrl?: string | null;
};

type ProjectScopeCandidate = {
  id: string;
  briefs?: readonly ProjectScopeBriefCandidate[] | null;
  referenceItems?: readonly ProjectScopeReferenceCandidate[] | null;
};

export function resolveProjectScopeHref(project: ProjectScopeCandidate): string {
  const internalBrief = project.briefs?.[0] ?? null;
  if (internalBrief) {
    // PE seam: donor /admin/project-engine lives at /app/project-engine.
    return `/app/project-engine/briefs/${internalBrief.id}`;
  }

  return pickProjectBriefExternalUrl(project.referenceItems) ?? `/app/production/projects/${project.id}/scope`;
}

export function pickProjectBriefExternalUrl(
  references: readonly ProjectScopeReferenceCandidate[] | null | undefined,
): string | null {
  const candidates = (references ?? []).filter(
    (reference) => reference.category === "BRIEF" && Boolean(reference.externalUrl?.trim()),
  );
  const preferred =
    candidates.find((reference) => {
      const haystack = [reference.title, reference.description, reference.externalUrl]
        .filter((value): value is string => Boolean(value))
        .join(" ")
        .toLowerCase();
      return haystack.includes("scope") || haystack.includes("approval") || haystack.includes("client");
    }) ?? candidates[0] ?? null;

  return preferred?.externalUrl?.trim() ?? null;
}

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}
