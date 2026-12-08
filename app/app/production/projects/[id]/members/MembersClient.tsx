"use client";

/**
 * Client UI for project member management: Stage 3.Q.
 *
 * Two surfaces:
 *  1. Current members list (with remove button per row).
 *  2. Add-member section: pick from existing tenant users or invite by
 *     email (the API route's POST accepts adminUserId OR email).
 *
 * Mutations call the existing /api/production/projects/[id]/members
 * endpoints from PR #102. We don't introduce new API surface here
 * just expose what's already shipped.
 */
import Link from "next/link";
import { useState, useTransition } from "react";
import { displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface MemberUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface MemberRow {
  id: string;
  addedAt: string;
  addedByName: string | null;
  user: MemberUser;
}

interface MembersClientProps {
  projectId: string;
  projectTitle: string;
  initialMembers: MemberRow[];
  availableUsers: MemberUser[];
}

export default function MembersClient({
  projectId,
  projectTitle,
  initialMembers,
  availableUsers,
}: MembersClientProps) {
  const router = useRouter();
  const isProjectClosed = useProjectClosed();
  const [members, setMembers] = useState<MemberRow[]>(initialMembers);
  const [available, setAvailable] = useState<MemberUser[]>(availableUsers);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Add by existing-user dropdown or by email
  const [selectedUserId, setSelectedUserId] = useState("");
  const [emailInvite, setEmailInvite] = useState("");

  function addMember(payload: { adminUserId?: string; email?: string }) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/members`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          id?: string;
          addedAt?: string;
          user?: MemberUser;
        };
        if (!res.ok) {
          setError(body.error ?? "Could not add member.");
          return;
        }
        if (body.id && body.user && body.addedAt) {
          const newMember: MemberRow = {
            id: body.id,
            addedAt: body.addedAt,
            addedByName: null,
            user: body.user,
          };
          setMembers((prev) => [...prev, newMember]);
          setAvailable((prev) => prev.filter((u) => u.id !== body.user!.id));
          setSelectedUserId("");
          setEmailInvite("");
        }
        // refresh server-rendered counts elsewhere
        router.refresh();
      } catch (err) {
        setError(
          displayErrorMessage(err, "The member could not be added. Try again."),
        );
      }
    });
  }

  function removeMember(memberId: string, userName: string) {
    if (
      !confirm(
        `Remove ${userName} from ${projectTitle}? They'll lose access on their next login.`,
      )
    )
      return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/members/${memberId}`,
          { method: "DELETE" },
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setError(body.error ?? "Could not remove member.");
          return;
        }
        const removed = members.find((m) => m.id === memberId);
        setMembers((prev) => prev.filter((m) => m.id !== memberId));
        if (removed) {
          setAvailable((prev) =>
            [...prev, removed.user].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          );
        }
        router.refresh();
      } catch (err) {
        setError(
          displayErrorMessage(
            err,
            "The member could not be removed. Try again.",
          ),
        );
      }
    });
  }

  return (
    <div className="space-y-10">
      {/* Current members */}
      <section>
        <h2 className="font-[family-name:var(--font-heading)] font-bold text-sm uppercase tracking-wide text-white mb-4">
          Current members ({members.length})
        </h2>
        {members.length === 0 ? (
          <div className="border border-card-border bg-card p-6 rounded-sm text-chrome text-sm">
            Nobody is added to just this project yet. Company admins and
            producers already see every project.
          </div>
        ) : (
          <div className="border border-card-border bg-card rounded-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border text-xs uppercase tracking-widest text-muted">
                  <th scope="col" className="text-left px-4 py-3 font-normal">
                    Name
                  </th>
                  <th scope="col" className="text-left px-4 py-3 font-normal">
                    Email
                  </th>
                  <th scope="col" className="text-left px-4 py-3 font-normal">
                    Role
                  </th>
                  <th scope="col" className="text-left px-4 py-3 font-normal">
                    Added
                  </th>
                  <th scope="col" className="text-right px-4 py-3 font-normal">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr
                    key={m.id}
                    className="border-b border-card-border last:border-0"
                  >
                    <td className="px-4 py-3 text-steel">{m.user.name}</td>
                    <td className="px-4 py-3 text-chrome">
                      <a
                        href={`mailto:${m.user.email}`}
                        className="hover:text-white underline-offset-2 hover:underline"
                      >
                        {m.user.email}
                      </a>
                    </td>
                    <td className="px-4 py-3 text-chrome">
                      {m.user.role.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {new Date(m.addedAt).toLocaleDateString()}
                      {m.addedByName ? (
                        <span className="text-xs"> by {m.addedByName}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!isProjectClosed && (
                        <button
                          onClick={() => removeMember(m.id, m.user.name)}
                          disabled={isPending}
                          className="text-xs uppercase tracking-widest text-red-400 hover:text-red-300 disabled:opacity-50 font-[family-name:var(--font-heading)]"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add member */}
      {!isProjectClosed && (
      <section>
        <h2 className="font-[family-name:var(--font-heading)] font-bold text-sm uppercase tracking-wide text-white mb-4">
          Add member
        </h2>
        <div className="grid md:grid-cols-2 gap-6">
          {/* From existing tenant users */}
          <div className="border border-card-border bg-card p-5 rounded-sm">
            <h3 className="text-xs font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-chrome mb-3">
              From your team
            </h3>
            {available.length === 0 ? (
              <p className="text-muted text-sm">
                Everyone on your team is already on this project.
              </p>
            ) : (
              <div className="space-y-3">
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full bg-black border border-card-border rounded-sm px-3 py-2 text-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                >
                  <option value="">Select a user…</option>
                  {available.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email}) · {u.role.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() =>
                    selectedUserId && addMember({ adminUserId: selectedUserId })
                  }
                  disabled={!selectedUserId || isPending}
                  className="w-full bg-steel text-black px-4 py-2 rounded-sm font-[family-name:var(--font-heading)] uppercase tracking-widest text-xs font-bold hover:bg-white transition-colors disabled:opacity-50"
                >
                  Add to project
                </button>
              </div>
            )}
          </div>

          {/* By email */}
          <div className="border border-card-border bg-card p-5 rounded-sm">
            <h3 className="text-xs font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-chrome mb-3">
              By email
            </h3>
            <p className="text-muted text-xs mb-3">
              The user must already exist in your tenant. To create a new field
              producer first,{" "}
              <Link
                href="/app/settings/users"
                className="text-chrome hover:text-steel underline-offset-2 hover:underline"
              >
                use the Users settings
              </Link>
              .
            </p>
            <div className="space-y-3">
              <input
                aria-label="user@yourcompany.com"
                type="email"
                value={emailInvite}
                onChange={(e) => setEmailInvite(e.target.value)}
                placeholder="user@yourcompany.com"
                className="w-full bg-black border border-card-border rounded-sm px-3 py-2 text-steel placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
              />
              <button
                onClick={() => {
                  const trimmed = emailInvite.trim().toLowerCase();
                  if (!trimmed.includes("@")) {
                    setError("Enter a valid email address.");
                    return;
                  }
                  addMember({ email: trimmed });
                }}
                disabled={!emailInvite.trim() || isPending}
                className="w-full bg-steel text-black px-4 py-2 rounded-sm font-[family-name:var(--font-heading)] uppercase tracking-widest text-xs font-bold hover:bg-white transition-colors disabled:opacity-50"
              >
                Add to project
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-4 border border-red-500/30 bg-red-500/5 text-red-400 px-4 py-3 rounded-sm text-sm">
            {error}
          </div>
        )}
      </section>
      )}
    </div>
  );
}
