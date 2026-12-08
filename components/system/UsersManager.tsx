"use client";
/* eslint-disable react-hooks/set-state-in-effect -- initial API hydration */

import { copyText } from "@/lib/clipboard";
import { formatSeatLimit, UNLIMITED_SEAT_LIMIT } from "@/lib/billing/founding-terms";
import Link from "next/link";
import { NO_EXPIRY } from "@/lib/link-expiry";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import {
  APP_SECTIONS,
  MEMBERSHIP_ROLE_LABELS as ROLE_LABELS,
  type AppSection,
} from "@/lib/section-permissions";
import styles from "./UsersManager.module.css";
import { useJevSearch } from "@/lib/search/use-jev-search";

type MembershipRole = "OWNER" | "ADMIN" | "MEMBER" | "FIELD_PRODUCER";
type MembershipStatus = "ACTIVE" | "SUSPENDED";

type User = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
  /** Sections this membership can open. See lib/section-permissions.ts. */
  sections: AppSection[];
  /** True for OWNER and ADMIN, who hold every section through their role. */
  roleHoldsAllSections: boolean;
  isCurrentUser: boolean;
  createdAt: string;
};

type Invite = {
  id: string;
  email: string;
  role: Exclude<MembershipRole, "OWNER">;
  /** What this invitation will confer on acceptance. Empty for an admin. */
  sections: AppSection[];
  expiresAt: string;
  createdAt: string;
};

type SeatState = {
  active: number;
  pending: number;
  used: number;
  included: number;
  extra: number;
  limit: number;
  planTier: string;
  planName: string;
};

type GeneratedInvite = Invite & { link: string; emailSent: boolean };

const EMPTY_SEATS: SeatState = {
  active: 0,
  pending: 0,
  used: 0,
  included: 0,
  extra: 0,
  limit: 0,
  planTier: "",
  planName: "",
};

const ROLE_DESCRIPTIONS: Record<MembershipRole, string> = {
  OWNER: "Full workspace, billing, and access control.",
  ADMIN: "Manage workspace operations and invite standard members.",
  MEMBER: "Standard access to the workspace and production tools.",
  FIELD_PRODUCER: "Focused on-set access without workspace administration.",
};

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : DATE_FORMATTER.format(date);
}

/**
 * An invite link stays open until it is used or revoked, stored as the far
 * future NO_EXPIRY date; that reads as no date at all, never as the year 9999.
 * Null means it does not expire.
 */
function formatExpiry(value: string) {
  return new Date(value).getTime() >= NO_EXPIRY.getTime() ? null : formatDate(value);
}

async function errorMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({}));
  return typeof body.error === "string" ? body.error : fallback;
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="m12.5 12.5 4 4" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect x="6.5" y="6.5" width="9" height="9" />
      <path d="M13.5 6.5v-2h-9v9h2" />
    </svg>
  );
}

/**
 * The section checkboxes, shared by the two panels that decide access.
 *
 * It was written inline in the edit panel and had no counterpart on the invite
 * form, which is why an invitation could only ever confer a role. Every
 * teammate invited into this product arrived holding nothing and read "ask the
 * owner" on the one page they could open. Extracting it rather than writing a
 * second copy means the two paths cannot drift into describing the same grant
 * differently.
 *
 * `roleGrantsEverything` is passed in rather than derived: the edit panel can
 * be looking at an OWNER, and the invite form cannot create one.
 */
function SectionGrantPicker({
  role,
  roleGrantsEverything,
  sections,
  setSections,
  disabled = false,
}: {
  role: MembershipRole;
  roleGrantsEverything: boolean;
  sections: AppSection[];
  setSections: Dispatch<SetStateAction<AppSection[]>>;
  disabled?: boolean;
}) {
  return (
    <fieldset className={styles.sectionGrants}>
      <legend>Sections</legend>
      {roleGrantsEverything ? (
        <p className={styles.sectionGrantsNote}>
          {ROLE_LABELS[role]}s can open every section. Change the role to member
          or field producer to grant sections one at a time.
        </p>
      ) : (
        <>
          <p className={styles.sectionGrantsNote}>
            Only the sections ticked here are reachable. Anything unticked is
            closed, and it does not appear in their navigation.
          </p>
          <div className={styles.sectionGrantsList}>
            {APP_SECTIONS.map((section) => {
              const checked = sections.includes(section.key);
              return (
                <label key={section.key} className={styles.sectionGrant}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) =>
                      setSections((current) =>
                        event.target.checked
                          ? [...current, section.key]
                          : current.filter((key) => key !== section.key),
                      )
                    }
                  />
                  <span>
                    <strong>{section.label}</strong>
                    <small>{section.summary}</small>
                  </span>
                </label>
              );
            })}
          </div>
          <div className={styles.sectionGrantsActions}>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                setSections(APP_SECTIONS.map((section) => section.key))
              }
            >
              Select all
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setSections([])}
            >
              Clear all
            </button>
          </div>
        </>
      )}
    </fieldset>
  );
}

export function UsersManager() {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const emailRef = useRef<HTMLInputElement>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [actorRole, setActorRole] = useState<MembershipRole>("MEMBER");
  const [invites, setInvites] = useState<Invite[]>([]);
  const [seats, setSeats] = useState<SeatState>(EMPTY_SEATS);
  const [loading, setLoading] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MembershipRole>("MEMBER");
  const [status, setStatus] = useState<MembershipStatus>("ACTIVE");
  const [sections, setSections] = useState<AppSection[]>([]);
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [generatedInvite, setGeneratedInvite] =
    useState<GeneratedInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    setLoadError("");
    try {
      const [userResponse, inviteResponse] = await Promise.all([
        fetch("/api/system/users"),
        fetch("/api/system/invites"),
      ]);
      if (!userResponse.ok) {
        throw new Error(
          await errorMessage(userResponse, "Workspace members could not be loaded."),
        );
      }
      if (!inviteResponse.ok) {
        throw new Error(
          await errorMessage(
            inviteResponse,
            "Seat and invitation details could not be loaded.",
          ),
        );
      }
      const [userBody, inviteBody] = await Promise.all([
        userResponse.json(),
        inviteResponse.json(),
      ]);
      setUsers(Array.isArray(userBody.users) ? userBody.users : []);
      setActorRole(userBody.actorRole ?? "MEMBER");
      setInvites(Array.isArray(inviteBody.invites) ? inviteBody.invites : []);
      setSeats(inviteBody.seats ?? EMPTY_SEATS);
      setHydrated(true);
    } catch (cause) {
      setLoadError(
        cause instanceof Error
          ? cause.message
          : "Workspace access could not be loaded.",
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const selectedUser = users.find((user) => user.id === editingId) ?? null;
  const activeOwnerCount = users.filter(
    (user) => user.role === "OWNER" && user.status === "ACTIVE",
  ).length;
  const isLastActiveOwner = Boolean(
    selectedUser?.role === "OWNER" &&
      selectedUser.status === "ACTIVE" &&
      activeOwnerCount <= 1,
  );
  const inviteAvailable = seats.limit > 0 && seats.used < seats.limit;
  const availableSeats = Math.max(0, seats.limit - seats.used);
  const seatPercent = seats.limit
    ? Math.min(100, Math.round((seats.used / seats.limit) * 100))
    : 0;
  const canEditAccess = actorRole === "OWNER";
  // OWNER and ADMIN hold every section through their role, so the section
  // checkboxes are shown read-only for them rather than pretending a grant
  // list is what carries their access.
  const roleGrantsEverything = role === "OWNER" || role === "ADMIN";
  /**
   * The invite form refuses to submit without a grant, mirroring the 400 the
   * route returns. Held here as well as there because a disabled button with a
   * stated reason is a better answer than a round trip that comes back with
   * one, and because the route has to hold it regardless: the form is not the
   * only way to POST.
   */
  const inviteBlockedForNoSections =
    !selectedUser && !roleGrantsEverything && sections.length === 0;
  const sectionsChanged = Boolean(
    selectedUser &&
      !roleGrantsEverything &&
      (selectedUser.sections.length !== sections.length ||
        selectedUser.sections.some((key) => !sections.includes(key))),
  );
  const hasAccessChanges = Boolean(
    selectedUser &&
      (selectedUser.role !== role ||
        selectedUser.status !== status ||
        sectionsChanged),
  );

  const searchResults = useJevSearch(
    query,
    users.map((user) => ({
      id: user.id,
      title: user.name,
      description: `${ROLE_LABELS[user.role]} ${user.status}`,
    })),
  );
  const filteredUsers = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return searchResults.filter(
      users,
      (user) => user.id,
      (user) =>
        !normalized ||
        [user.name, user.email, ROLE_LABELS[user.role], user.status]
          .join(" ")
          .toLowerCase()
          .includes(normalized),
    );
  }, [query, searchResults, users]);

  function clearMessages() {
    setError("");
    setNotice("");
  }

  function showInvitePanel() {
    setEditingId(null);
    setEmail("");
    setRole("MEMBER");
    setStatus("ACTIVE");
    setSections([]);
    setGeneratedInvite(null);
    setCopied(false);
    clearMessages();
    window.setTimeout(() => emailRef.current?.focus(), 0);
  }

  function startEdit(user: User) {
    setEditingId(user.id);
    setRole(user.role);
    setStatus(user.status);
    setSections(user.roleHoldsAllSections ? [] : user.sections);
    setGeneratedInvite(null);
    setCopied(false);
    clearMessages();
  }

  async function confirmAccessChange(user: User) {
    if (user.role !== "OWNER" && role === "OWNER") {
      return confirm({
        title: "Grant owner access",
        message: `Make ${user.name} an owner? Owners can change billing, roles, and workspace access.`,
        confirmLabel: "Grant owner access",
      });
    }
    if (user.role === "OWNER" && role !== "OWNER") {
      return confirm({
        title: "Remove owner access",
        message: `Change ${user.name} from owner to ${ROLE_LABELS[role].toLowerCase()}? They will lose billing and workspace access controls.`,
        confirmLabel: "Change role",
        destructive: true,
      });
    }
    if (user.status === "ACTIVE" && status === "SUSPENDED") {
      return confirm({
        title: "Suspend sign-in access",
        message: user.isCurrentUser
          ? "Suspend your own access? You will no longer be able to sign in to this workspace until another owner reactivates you."
          : `Suspend ${user.name}? They will not be able to sign in until an owner reactivates them.`,
        confirmLabel: "Suspend access",
        destructive: true,
      });
    }
    return true;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearMessages();

    if (selectedUser && !(await confirmAccessChange(selectedUser))) return;

    setSubmitting(true);
    try {
      if (selectedUser) {
        const response = await fetch(`/api/system/users/${selectedUser.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          // A role that holds every section has nothing to send: grants would
          // be ignored by the gate, so writing them would only create a row
          // that disagrees with what is enforced.
          body: JSON.stringify(
            roleGrantsEverything ? { role, status } : { role, status, sections },
          ),
        });
        if (!response.ok) {
          throw new Error(
            await errorMessage(response, "Workspace access could not be updated."),
          );
        }
        setNotice(`${selectedUser.name}'s workspace access was updated.`);
        await load();
      } else {
        const response = await fetch("/api/system/invites", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, role, sections }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(body.error ?? "The invitation link could not be created.");
        }
        setGeneratedInvite({
          id: body.id,
          email: body.email,
          role: body.role,
          sections,
          expiresAt: body.expiresAt,
          createdAt: new Date().toISOString(),
          link: `${location.origin}${body.acceptPath}`,
          // What the route reports the mail provider ACCEPTED, not that a send
          // was attempted. An owner told "emailed" for a message that never
          // left would never think to pass the link on themselves.
          emailSent: body.emailSent === true,
        });
        setCopied(false);
        setNotice(
          body.emailSent === true
            ? `Invitation emailed to ${body.email}.`
            : `Invitation link created for ${body.email}. The email could not be sent, so send this link yourself.`,
        );
        await load();
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Workspace access could not be saved.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyInviteLink() {
    if (!generatedInvite) return;
    setError("");
    if (await copyText(generatedInvite.link)) {
      setCopied(true);
      setNotice("Invitation link copied.");
    } else {
      setCopied(false);
      setError("The link could not be copied. Select it and copy it manually.");
    }
  }

  async function remove(user: User) {
    if (
      !(await confirm({
        title: "Remove workspace access",
        message: `Remove ${user.name} from this workspace? Their account will remain intact, but they will lose access to this workspace.`,
        confirmLabel: "Remove access",
        destructive: true,
      }))
    ) {
      return;
    }
    clearMessages();
    const response = await fetch(`/api/system/users/${user.id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(
        await errorMessage(response, "Workspace access could not be removed."),
      );
      return;
    }
    showInvitePanel();
    setNotice(`${user.name} no longer has access to this workspace.`);
    await load();
  }

  async function revoke(invite: Invite) {
    if (
      !(await confirm({
        title: "Revoke invitation",
        message: `Revoke the invitation for ${invite.email}? The link will stop working and the reserved seat will be released.`,
        confirmLabel: "Revoke invitation",
        destructive: true,
      }))
    ) {
      return;
    }
    clearMessages();
    const response = await fetch(`/api/system/invites/${invite.id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(
        await errorMessage(response, "The invitation could not be revoked."),
      );
      return;
    }
    if (generatedInvite?.id === invite.id) setGeneratedInvite(null);
    setNotice(`Invitation for ${invite.email} was revoked.`);
    await load();
  }

  return (
    <AdminPaperPage width="wide" className={styles.page}>
      <AdminPaperHeader
        title="Workspace Access"
        summary="Control who can sign in, what they can change, and how many operator seats are committed."
        meta={hydrated ? `${users.length} member${users.length === 1 ? "" : "s"}` : "Checking access"}
        action={
          <button
            type="button"
            onClick={showInvitePanel}
            disabled={!hydrated || !inviteAvailable}
            className={styles.headerAction}
          >
            Invite member
          </button>
        }
      />

      {loading ? (
        <div className={styles.loadingState} aria-live="polite" aria-busy="true">
          <span>Loading workspace access</span>
          <div className={styles.loadingLine} />
          <div className={styles.loadingLine} />
          <div className={styles.loadingLine} />
        </div>
      ) : !hydrated ? (
        <section className={styles.loadFailure} role="alert">
          <p className={styles.eyebrow}>Workspace access unavailable</p>
          <h2>Member and seat details could not be loaded.</h2>
          <p>{loadError}</p>
          <button type="button" onClick={() => void load(true)} className={styles.secondaryButton}>
            Try again
          </button>
        </section>
      ) : (
        <div className={styles.manager}>
          {loadError ? (
            <div className={styles.alert} role="alert" data-tone="error">
              <span>{loadError}</span>
              <button type="button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : null}
          {error ? (
            <div className={styles.alert} role="alert" data-tone="error">
              <span>{error}</span>
              <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
                Dismiss
              </button>
            </div>
          ) : null}
          {notice ? (
            <div className={styles.alert} role="status" data-tone="success">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice("")} aria-label="Dismiss confirmation">
                Dismiss
              </button>
            </div>
          ) : null}

          <section className={styles.seatOverview} aria-labelledby="seat-overview-title">
            <div className={styles.seatMeasure}>
              <p id="seat-overview-title">Operator seats</p>
              <strong>
                {seats.used}<span> / {formatSeatLimit(seats.limit)}</span>
              </strong>
            </div>
            <div className={styles.seatProgressBlock}>
              <div className={styles.seatProgressCopy}>
                <span>{seats.limit >= UNLIMITED_SEAT_LIMIT ? "Unlimited during founding trial" : availableSeats ? `${availableSeats} available` : "Capacity reached"}</span>
                <span>{seats.active} active · {seats.pending} pending</span>
              </div>
              <div
                className={styles.seatProgress}
                role="meter"
                aria-label={`${seats.used} of ${seats.limit} operator seats committed`}
                aria-valuemin={0}
                aria-valuemax={Math.max(1, seats.limit)}
                aria-valuenow={seats.used}
              >
                <span style={{ width: `${seatPercent}%` }} />
              </div>
              <p>Pending invitations reserve a seat until accepted, revoked, or expired.</p>
            </div>
            <div className={styles.planSummary}>
              <span>{seats.planName || "Workspace"} plan</span>
              <small>
                {seats.included} included
                {seats.extra ? ` + ${seats.extra} added` : ""}
              </small>
              <Link href="/app/settings">Review plan</Link>
            </div>
          </section>

          <div className={styles.workspaceGrid}>
            <section className={styles.membersSection} aria-labelledby="members-title">
              <div className={styles.sectionHeader}>
                <div>
                  <p className={styles.eyebrow}>Workspace roster</p>
                  <h2 id="members-title">Members</h2>
                  <p>
                    {canEditAccess
                      ? "Select a member to change their role or sign-in status."
                      : "You can invite members. Only owners can change existing access."}
                  </p>
                </div>
                <label className={styles.searchField}>
                  <span className={styles.srOnly}>Search members</span>
                  <SearchIcon />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search members"
                  />
                </label>
              </div>

              <div className={styles.tableWrap}>
                <table className={styles.membersTable}>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Sections</th>
                      <th scope="col">Joined</th>
                      <th scope="col"><span className={styles.srOnly}>Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((user) => (
                      <tr key={user.id} data-selected={editingId === user.id ? "true" : undefined}>
                        <td data-label="Member">
                          <strong>{user.name}</strong>
                          <span>{user.email}</span>
                          {user.isCurrentUser ? <small>You</small> : null}
                        </td>
                        <td data-label="Role">
                          <span className={styles.roleLabel} data-role={user.role.toLowerCase()}>
                            {ROLE_LABELS[user.role]}
                          </span>
                        </td>
                        <td data-label="Status">
                          <span className={styles.statusLabel} data-status={user.status.toLowerCase()}>
                            <i aria-hidden="true" />
                            {user.status === "ACTIVE" ? "Active" : "Suspended"}
                          </span>
                        </td>
                        <td data-label="Sections">
                          <span className={styles.sectionCountLabel}>
                            {user.roleHoldsAllSections
                              ? "All sections"
                              : user.sections.length === 0
                                ? "None granted"
                                : `${user.sections.length} of ${APP_SECTIONS.length}`}
                          </span>
                        </td>
                        <td data-label="Joined" className={styles.dateCell}>
                          {formatDate(user.createdAt)}
                        </td>
                        <td data-label="Action" className={styles.actionCell}>
                          {canEditAccess ? (
                            <button
                              type="button"
                              onClick={() => startEdit(user)}
                              aria-pressed={editingId === user.id}
                              className={styles.rowAction}
                            >
                              {editingId === user.id ? "Editing" : "Edit access"}
                            </button>
                          ) : (
                            <span className={styles.readOnlyLabel}>View only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredUsers.length === 0 ? (
                <div className={styles.emptyState}>
                  <strong>No members match “{query}”.</strong>
                  <button type="button" onClick={() => setQuery("")}>
                    Clear search
                  </button>
                </div>
              ) : null}
            </section>

            <aside className={styles.actionPanel} aria-labelledby="access-action-title">
              {selectedUser ? (
                <>
                  <div className={styles.panelHeader}>
                    <div>
                      <p className={styles.eyebrow}>Member controls</p>
                      <h2 id="access-action-title">Edit access</h2>
                    </div>
                    <button type="button" onClick={showInvitePanel} className={styles.closePanel}>
                      Close
                    </button>
                  </div>

                  <div className={styles.memberIdentity}>
                    <strong>{selectedUser.name}</strong>
                    <span>{selectedUser.email}</span>
                    {selectedUser.isCurrentUser ? <small>Your account</small> : null}
                  </div>

                  <form onSubmit={handleSubmit} className={styles.accessForm}>
                    <label className={styles.field}>
                      <span>Role</span>
                      <select
                        value={role}
                        onChange={(event) => setRole(event.target.value as MembershipRole)}
                        disabled={isLastActiveOwner}
                      >
                        <option value="OWNER">Owner</option>
                        <option value="ADMIN">Admin</option>
                        <option value="MEMBER">Member</option>
                        <option value="FIELD_PRODUCER">Field producer</option>
                      </select>
                      <small>{ROLE_DESCRIPTIONS[role]}</small>
                    </label>

                    <label className={styles.field}>
                      <span>Sign-in status</span>
                      <select
                        value={status}
                        onChange={(event) => setStatus(event.target.value as MembershipStatus)}
                        disabled={isLastActiveOwner}
                      >
                        <option value="ACTIVE">Active: can sign in</option>
                        <option value="SUSPENDED">Suspended: sign-in blocked</option>
                      </select>
                      <small>
                        Suspending access keeps the membership record and frees its active seat.
                      </small>
                    </label>

                    <SectionGrantPicker
                      role={role}
                      roleGrantsEverything={roleGrantsEverything}
                      sections={sections}
                      setSections={setSections}
                    />

                    {isLastActiveOwner ? (
                      <div className={styles.protectedNote} role="note">
                        <strong>Last active owner</strong>
                        <span>Add another owner before changing this role or suspending access.</span>
                      </div>
                    ) : null}

                    <div className={styles.formActions}>
                      <button
                        type="submit"
                        disabled={submitting || !hasAccessChanges || isLastActiveOwner}
                        className={styles.primaryButton}
                      >
                        {submitting ? "Saving access…" : "Save access"}
                      </button>
                      <button type="button" onClick={showInvitePanel} className={styles.tertiaryButton}>
                        Cancel
                      </button>
                    </div>
                  </form>

                  {!selectedUser.isCurrentUser && selectedUser.role !== "OWNER" ? (
                    <div className={styles.dangerZone}>
                      <div>
                        <strong>Remove from workspace</strong>
                        <span>Their account remains intact, but this workspace disappears.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void remove(selectedUser)}
                        className={styles.dangerButton}
                      >
                        Remove access
                      </button>
                    </div>
                  ) : null}
                </>
              ) : generatedInvite ? (
                <>
                  <div className={styles.panelHeader}>
                    <div>
                      <p className={styles.eyebrow}>Invitation ready</p>
                      <h2 id="access-action-title">
                        {generatedInvite.emailSent ? "Invitation sent" : "Copy this link now"}
                      </h2>
                    </div>
                  </div>
                  <div className={styles.inviteSuccess}>
                    <strong>{generatedInvite.email}</strong>
                    <span>
                      {ROLE_LABELS[generatedInvite.role]} ·{" "}
                      {formatExpiry(generatedInvite.expiresAt)
                        ? `expires ${formatExpiry(generatedInvite.expiresAt)}`
                        : "open until used or revoked"}
                    </span>
                  </div>
                  <p className={styles.panelCopy}>
                    {generatedInvite.emailSent
                      ? "We emailed this link to them. It is here too, in case you would rather send it yourself. It will not be shown again after you leave the page."
                      : "The email could not be sent, so this link is the only copy. It will not be shown again after you leave the page. Send it through your approved channel."}
                  </p>
                  <label className={styles.field}>
                    <span>One-time invitation link</span>
                    <input
                      type="text"
                      readOnly
                      value={generatedInvite.link}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void copyInviteLink()}
                    className={styles.primaryButton}
                  >
                    <CopyIcon />
                    {copied ? "Link copied" : "Copy invitation link"}
                  </button>
                  <button type="button" onClick={showInvitePanel} className={styles.tertiaryButton}>
                    {inviteAvailable ? "Invite another member" : "Done"}
                  </button>
                </>
              ) : (
                /* The invite form is the only thing in this panel that nobody
                   asked for. It rendered open at 765px, on top of a 115px
                   capacity note, above a roster that is 204px, so a producer
                   who came to read who has access got a form instead and had
                   to scroll past it. Closed, the panel is its own heading and
                   opening it is a decision.

                   `.panelHeader` is display:flex and cannot move onto the
                   summary: changing a summary's display box costs it its
                   native disclosure role. It stays a child. */
                <details className="paper-disclosure">
                  <summary>
                  <div className={styles.panelHeader}>
                    <div>
                      <p className={styles.eyebrow}>Add workspace access</p>
                      <h2 id="access-action-title">Invite a member</h2>
                    </div>
                  </div>
                  </summary>
                  <p className={styles.panelCopy}>
                    Create a one-time link. It stays open until it is used or revoked, and the invitation reserves one operator seat immediately.
                  </p>

                  {!inviteAvailable ? (
                    <div className={styles.capacityNote} role="note">
                      <strong>All {seats.limit} operator seats are committed.</strong>
                      <span>
                        Revoke a pending invitation, suspend unused access, or change the workspace plan before inviting someone else.
                      </span>
                      <Link href="/app/settings">Review plan and billing</Link>
                    </div>
                  ) : null}

                  <form onSubmit={handleSubmit} className={styles.accessForm}>
                    <label className={styles.field}>
                      <span>Work email</span>
                      <input
                        ref={emailRef}
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="producer@company.com"
                        autoComplete="email"
                        required
                        disabled={!inviteAvailable}
                      />
                    </label>
                    <label className={styles.field}>
                      <span>Starting role</span>
                      <select
                        value={role}
                        onChange={(event) => setRole(event.target.value as MembershipRole)}
                        disabled={!inviteAvailable}
                      >
                        {actorRole === "OWNER" ? <option value="ADMIN">Admin</option> : null}
                        <option value="MEMBER">Member</option>
                        <option value="FIELD_PRODUCER">Field producer</option>
                      </select>
                      <small>{ROLE_DESCRIPTIONS[role]}</small>
                    </label>

                    <SectionGrantPicker
                      role={role}
                      roleGrantsEverything={roleGrantsEverything}
                      sections={sections}
                      setSections={setSections}
                      disabled={!inviteAvailable}
                    />

                    {inviteBlockedForNoSections ? (
                      <div className={styles.capacityNote} role="note">
                        <strong>Choose at least one section.</strong>
                        <span>
                          A {ROLE_LABELS[role].toLowerCase()} invited with none
                          can sign in and open nothing. They would land on
                          Getting Started with no way in and no way to ask.
                        </span>
                      </div>
                    ) : null}

                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !inviteAvailable ||
                        !email.trim() ||
                        inviteBlockedForNoSections
                      }
                      className={styles.primaryButton}
                    >
                      {submitting ? "Creating link…" : "Create invitation link"}
                    </button>
                  </form>
                </details>
              )}
            </aside>
          </div>

          <section className={styles.invitesSection} aria-labelledby="pending-invites-title">
            <div className={styles.sectionHeader}>
              <div>
                <p className={styles.eyebrow}>Reserved access</p>
                <h2 id="pending-invites-title">Pending invitations</h2>
                <p>Revoke links that are no longer needed to release their seats immediately.</p>
              </div>
              <span className={styles.sectionCount}>{invites.length} pending</span>
            </div>

            {invites.length ? (
              <div className={styles.inviteList}>
                {invites.map((invite) => (
                  <article key={invite.id} className={styles.inviteRow}>
                    <div>
                      <strong>{invite.email}</strong>
                      <span>{ROLE_LABELS[invite.role]}</span>
                    </div>
                    <dl>
                      <div>
                        <dt>Created</dt>
                        <dd>{formatDate(invite.createdAt)}</dd>
                      </div>
                      <div>
                        <dt>Expires</dt>
                        <dd>{formatExpiry(invite.expiresAt) ?? "Never"}</dd>
                      </div>
                    </dl>
                    <button
                      type="button"
                      onClick={() => void revoke(invite)}
                      className={styles.revokeButton}
                    >
                      Revoke link
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <div className={styles.pendingEmpty}>
                <strong>No pending invitations.</strong>
                <span>No seats are being held by unaccepted links.</span>
              </div>
            )}
          </section>
        </div>
      )}

      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}
