"use client";

import { useEffect, useState } from "react";

interface WorkspaceMember {
  id: string;
  name: string;
  email: string;
}

interface Props {
  /** The stored AuthUser id, or "" for unassigned. */
  value: string;
  onChange: (value: string) => void;
  /** Wording above the control. "Owner" everywhere it is used today. */
  label?: string;
  /** What the empty choice reads as. */
  unassignedLabel?: string;
  className?: string;
}

/**
 * Picks the Owner of a row from the workspace's own active members.
 *
 * This replaced a free-text "Owner user ID (optional)" box on three forms. A
 * producer does not know anyone's user id, so the box collected names, and the
 * tables, which truncate to eight characters on the assumption of a cuid,
 * printed them back as "User example-". See lib/owner-user.ts.
 *
 * /api/app/users returns this workspace's ACTIVE members and exists for exactly
 * this: it is exempted from the section-permission map with the note "the names
 * of the workspace's own members, for an assignee picker", and the task board
 * has filled its assignee dropdown from it since before wrap existed.
 */
export default function OwnerSelect({
  value,
  onChange,
  label = "Owner",
  unassignedLabel = "Unassigned",
  className = "block flex-1 min-w-[10rem]",
}: Props) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">(
    "loading",
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/app/users")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((rows: WorkspaceMember[]) => {
        if (cancelled) return;
        setMembers(rows);
        setLoadState("ready");
      })
      .catch(() => {
        // An empty dropdown after a failed fetch reads as "this workspace has
        // no members", which is a different and much more alarming statement
        // than "the list did not load". Say which one happened.
        if (!cancelled) setLoadState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A stored value that names nobody on the list is a legacy free-text owner,
  // from before this was a picker. Carrying it as its own option is what stops
  // an unrelated edit from silently clearing it: a <select> whose value matches
  // no option renders blank, and saving that blank would erase the record of
  // who was on it.
  const isLegacyValue =
    value !== "" && !members.some((member) => member.id === value);

  return (
    <label className={className}>
      <span className="text-[10px] uppercase tracking-widest text-muted">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loadState === "loading"}
        className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
      >
        <option value="">{unassignedLabel}</option>
        {isLegacyValue && <option value={value}>{value}</option>}
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name}
          </option>
        ))}
      </select>
      {loadState === "failed" && (
        <span className="mt-1 block text-xs text-red-400">
          Could not load your workspace members. Reload to try again; the rest
          of this form still saves.
        </span>
      )}
    </label>
  );
}
