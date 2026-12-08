"use client";
/* eslint-disable react-hooks/set-state-in-effect -- initial API hydration */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import styles from "./SessionsManager.module.css";

type SessionRow = {
  id: string;
  userId: string;
  email: string;
  name: string;
  device: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  active: boolean;
  isCurrentUser: boolean;
};

const WHEN = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function formatWhen(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : WHEN.format(date);
}

/**
 * Turn a User-Agent into something a person can recognise their own laptop by.
 * Best effort on purpose: the string is a hint for "is this the device I am
 * thinking of", not an identifier anything depends on.
 */
function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const platform = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(userAgent);
  const browser = /Edg|OPR|Chrome|Firefox|Safari/.exec(userAgent);
  const platformName =
    platform?.[0] === "Macintosh" ? "Mac" : (platform?.[0] ?? "Unknown");
  const browserName =
    browser?.[0] === "Edg"
      ? "Edge"
      : browser?.[0] === "OPR"
        ? "Opera"
        : (browser?.[0] ?? "browser");
  return `${platformName} · ${browserName}`;
}

async function errorMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({}));
  return typeof body.error === "string" ? body.error : fallback;
}

export function SessionsManager() {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/system/sessions");
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "Sessions could not be loaded."),
        );
      }
      const body = await response.json();
      setSessions(Array.isArray(body.sessions) ? body.sessions : []);
      setHydrated(true);
    } catch (cause) {
      setLoadError(
        cause instanceof Error ? cause.message : "Sessions could not be loaded.",
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const active = useMemo(
    () => sessions.filter((row) => row.active),
    [sessions],
  );
  const ended = useMemo(
    () => sessions.filter((row) => !row.active),
    [sessions],
  );

  async function revokeOne(row: SessionRow) {
    const ok = await confirm({
      title: "End this session",
      message: row.isCurrentUser
        ? "End this session? If it is the browser you are using right now, you will be signed out."
        : `End ${row.name}'s session on ${describeDevice(row.device)}? They will be signed out on their next request.`,
      confirmLabel: "End session",
      destructive: true,
    });
    if (!ok) return;
    setError("");
    setNotice("");
    setBusyId(row.id);
    try {
      const response = await fetch(`/api/system/sessions/${row.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "The session could not be ended."),
        );
      }
      setNotice(`Session on ${describeDevice(row.device)} was ended.`);
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The session could not be ended.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function revokeAllFor(row: SessionRow) {
    const ok = await confirm({
      title: "Sign out everywhere",
      message: `End every session ${row.name} has in this workspace? Their access to other workspaces is not affected.`,
      confirmLabel: "Sign out everywhere",
      destructive: true,
    });
    if (!ok) return;
    setError("");
    setNotice("");
    setBusyId(row.id);
    try {
      const response = await fetch(
        `/api/system/sessions?userId=${encodeURIComponent(row.userId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        throw new Error(
          await errorMessage(response, "The sessions could not be ended."),
        );
      }
      const body = await response.json().catch(() => ({}));
      setNotice(
        `Ended ${body.revoked ?? 0} session${body.revoked === 1 ? "" : "s"} for ${row.name}.`,
      );
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The sessions could not be ended.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminPaperPage width="wide" className={styles.page}>
      <AdminPaperHeader
        title="Signed-in Sessions"
        summary="Every device currently signed in to this workspace, and the button that cuts one off."
        meta={
          hydrated
            ? `${active.length} active session${active.length === 1 ? "" : "s"}`
            : "Checking sessions"
        }
      />

      {loading ? (
        <div className={styles.loadingState} aria-live="polite" aria-busy="true">
          <span>Loading sessions</span>
          <div className={styles.loadingLine} />
          <div className={styles.loadingLine} />
        </div>
      ) : !hydrated ? (
        <section className={styles.loadFailure} role="alert">
          <h2>Sessions could not be loaded.</h2>
          <p>{loadError}</p>
          <button type="button" onClick={() => void load(true)}>
            Try again
          </button>
        </section>
      ) : (
        <div className={styles.manager}>
          {error ? (
            <div className={styles.alert} role="alert" data-tone="error">
              <span>{error}</span>
              <button type="button" onClick={() => setError("")}>
                Dismiss
              </button>
            </div>
          ) : null}
          {notice ? (
            <div className={styles.alert} role="status" data-tone="success">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice("")}>
                Dismiss
              </button>
            </div>
          ) : null}

          <p className={styles.explainer}>
            Removing someone from the workspace already blocks them. Ending a
            session is for the case where the account stays but a device should
            not: a lost laptop, a shared machine, a freelancer whose booking
            finished. It takes effect on their next request, without changing
            anyone&rsquo;s password.
          </p>

          <section aria-labelledby="active-sessions-title">
            <div className={styles.sectionHeader}>
              <h2 id="active-sessions-title">Active</h2>
              <span>{active.length}</span>
            </div>
            {active.length === 0 ? (
              <div className={styles.empty}>
                <strong>No active sessions.</strong>
                <span>Nobody is signed in to this workspace right now.</span>
              </div>
            ) : (
              <ul className={styles.list}>
                {active.map((row) => (
                  <li key={row.id} className={styles.row}>
                    <div className={styles.identity}>
                      <strong>{row.name}</strong>
                      <span>{row.email}</span>
                      {row.isCurrentUser ? <small>You</small> : null}
                    </div>
                    <dl className={styles.detail}>
                      <div>
                        <dt>Device</dt>
                        <dd>{describeDevice(row.device)}</dd>
                      </div>
                      <div>
                        <dt>Last active</dt>
                        <dd>{formatWhen(row.lastSeenAt)}</dd>
                      </div>
                      <div>
                        <dt>Signed in</dt>
                        <dd>{formatWhen(row.createdAt)}</dd>
                      </div>
                      <div>
                        <dt>Address</dt>
                        <dd>{row.ipAddress ?? "Unknown"}</dd>
                      </div>
                    </dl>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        onClick={() => void revokeOne(row)}
                        disabled={busyId === row.id}
                        className={styles.dangerButton}
                      >
                        End session
                      </button>
                      <button
                        type="button"
                        onClick={() => void revokeAllFor(row)}
                        disabled={busyId === row.id}
                        className={styles.tertiaryButton}
                      >
                        Sign out everywhere
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {ended.length ? (
            <section aria-labelledby="ended-sessions-title">
              <div className={styles.sectionHeader}>
                <h2 id="ended-sessions-title">Recently ended</h2>
                <span>{ended.length}</span>
              </div>
              <ul className={styles.list} data-tone="muted">
                {ended.map((row) => (
                  <li key={row.id} className={styles.row} data-ended="true">
                    <div className={styles.identity}>
                      <strong>{row.name}</strong>
                      <span>{row.email}</span>
                    </div>
                    <dl className={styles.detail}>
                      <div>
                        <dt>Device</dt>
                        <dd>{describeDevice(row.device)}</dd>
                      </div>
                      <div>
                        <dt>Ended</dt>
                        <dd>
                          {row.revokedAt
                            ? formatWhen(row.revokedAt)
                            : "Expired"}
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}
