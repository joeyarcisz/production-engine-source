import { adminJson } from "./admin-fetch";

export type ProjectScopeFields = {
  description: string | null;
  deliverableNotes: string | null;
  notes: string | null;
};

/** A focused edit must not resend stale budget, dates or contact fields. */
export async function saveProjectScope(projectId: string, fields: ProjectScopeFields): Promise<ProjectScopeFields> {
  const saved = await adminJson<ProjectScopeFields>(
    `/api/production/projects/${projectId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        description: fields.description?.trim() || null,
        deliverableNotes: fields.deliverableNotes?.trim() || null,
        notes: fields.notes?.trim() || null,
      }),
    },
    "The brief could not be saved. Your writing is still here; try again.",
  );
  return { description: saved.description, deliverableNotes: saved.deliverableNotes, notes: saved.notes };
}
