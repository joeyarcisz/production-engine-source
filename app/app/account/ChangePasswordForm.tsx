"use client";

import { useState } from "react";

const IRON = "#5c5446";
const INK = "#0a0a0a";
const PAPER_HI = "#eae3d2";

const field: React.CSSProperties = {
  width: "100%",
  padding: "9px 11px",
  fontSize: 14,
  fontFamily: "var(--font-inter)",
  color: INK,
  background: PAPER_HI,
  border: `1px solid ${IRON}`,
  borderRadius: 4,
};

/** Change-password form posting to /api/auth/change-password. */
export function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState(null);
    if (next !== confirm) {
      setState({ ok: false, msg: "New passwords do not match." });
      return;
    }
    setPending(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setState({ ok: true, msg: "Password changed. Other devices have been signed out." });
        setCurrent("");
        setNext("");
        setConfirm("");
      } else {
        setState({ ok: false, msg: data.error ?? "Could not change password." });
      }
    } catch {
      setState({ ok: false, msg: "Could not change password. Check your connection." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 12, maxWidth: 360 }}>
      <label style={{ display: "grid", gap: 4, fontSize: 13, color: IRON }}>
        Current password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          style={field}
        />
      </label>
      <label style={{ display: "grid", gap: 4, fontSize: 13, color: IRON }}>
        New password
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          style={field}
        />
      </label>
      <label style={{ display: "grid", gap: 4, fontSize: 13, color: IRON }}>
        Confirm new password
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          style={field}
        />
      </label>
      {state ? (
        <p
          role={state.ok ? "status" : "alert"}
          style={{ margin: 0, fontSize: 13, color: state.ok ? "#2f6b3a" : "#8a2b1d" }}
        >
          {state.msg}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || !current || !next || !confirm}
        style={{
          padding: "9px 12px",
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          fontFamily: "var(--font-rajdhani), Rajdhani, sans-serif",
          color: PAPER_HI,
          background: INK,
          border: "none",
          borderRadius: 4,
          cursor: pending ? "wait" : "pointer",
          opacity: pending || !current || !next || !confirm ? 0.6 : 1,
          justifySelf: "start",
        }}
      >
        {pending ? "Saving" : "Change password"}
      </button>
    </form>
  );
}
