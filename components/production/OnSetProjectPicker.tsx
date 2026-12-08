"use client";

import { useRouter } from "next/navigation";

/**
 * Which project a receipt on the on-set page gets coded to. A plain select
 * that rewrites the page's own `?project=` query param, so the choice
 * survives a refresh and there is nothing else on screen to tap first.
 */
export default function OnSetProjectPicker({
  projectId,
  projects,
}: {
  projectId: string;
  projects: { id: string; name: string }[];
}) {
  const router = useRouter();
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest text-muted">
        Project
      </span>
      <select
        value={projectId}
        onChange={(event) =>
          router.push(`/app/on-set?project=${event.target.value}`)
        }
        className="mt-1 w-full min-h-[44px] rounded border border-card-border bg-transparent px-3 py-2 text-base text-steel"
      >
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
    </label>
  );
}
