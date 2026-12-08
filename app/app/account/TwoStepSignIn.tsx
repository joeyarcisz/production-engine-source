"use client";

import { copyText } from "@/lib/clipboard";
import { useState } from "react";

const field: React.CSSProperties = {
  width: 160,
  padding: "8px 10px",
  fontSize: 15,
  letterSpacing: "0.1em",
  border: "1px solid var(--color-steel)",
  borderRadius: 4,
  background: "transparent",
  color: "inherit",
};

const button: React.CSSProperties = {
  padding: "8px 14px",
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  border: "1px solid var(--color-ink, #0a0a0a)",
  borderRadius: 4,
  background: "var(--color-ink, #0a0a0a)",
  color: "var(--color-paper, #eae3d2)",
  cursor: "pointer",
};

const quiet: React.CSSProperties = { ...button, background: "transparent", color: "inherit" };
const muted: React.CSSProperties = { margin: "0 0 12px", fontSize: 13, color: "var(--color-muted)", maxWidth: 440, lineHeight: 1.6 };

type Setup = { secret: string; qrSvg: string };

async function post(body: Record<string, string>) {
  const res = await fetch("/api/auth/mfa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    secret?: string;
    qrSvg?: string;
    recoveryCodes?: string[];
  };
  return { ok: res.ok, data };
}

/**
 * Two-step sign-in on the Account page. Off: an offer and a Set up button.
 * Setting up: QR code, the key for typing in by hand, and a code box.
 * Just turned on: the 10 recovery codes, shown once. On: a code box to turn
 * it off.
 */
export function TwoStepSignIn({
  initialEnabled,
  initialCodesLeft,
}: {
  initialEnabled: boolean;
  initialCodesLeft: number;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [codesLeft, setCodesLeft] = useState(initialCodesLeft);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(body: Record<string, string>, onOk: (data: Awaited<ReturnType<typeof post>>["data"]) => void) {
    setPending(true);
    setError(null);
    try {
      const { ok, data } = await post(body);
      if (!ok) {
        setError(data.error ?? "Something went wrong. Try again.");
        return;
      }
      setCode("");
      onOk(data);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const errorLine = error ? (
    <p role="alert" style={{ margin: "10px 0 0", fontSize: 13, color: "#8a2b1d" }}>
      {error}
    </p>
  ) : null;

  const codeBox = (label: string, placeholder: string) => (
    <label style={{ display: "grid", gap: 4, fontSize: 13, color: "var(--color-muted)" }}>
      {label}
      <input
        inputMode={placeholder === "123456" ? "numeric" : "text"}
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder={placeholder}
        style={field}
      />
    </label>
  );

  if (recoveryCodes) {
    return (
      <div>
        <p style={muted}>
          Two-step sign-in is on. Save these recovery codes somewhere safe, away from your phone. Each one signs you
          in once if you lose your phone. This is the only time they are shown.
        </p>
        <ol
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, max-content)",
            gap: "6px 32px",
            margin: "0 0 16px",
            paddingLeft: 24,
            fontFamily: "var(--font-mono, ui-monospace, monospace)",
            fontSize: 15,
          }}
        >
          {recoveryCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            style={quiet}
            onClick={() => void copyText(recoveryCodes.join("\n"))}
          >
            Copy codes
          </button>
          <button type="button" style={button} onClick={() => setRecoveryCodes(null)}>
            I saved them
          </button>
        </div>
      </div>
    );
  }

  if (enabled) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run({ action: "disable", code }, () => {
            setEnabled(false);
            setCodesLeft(0);
          });
        }}
      >
        <p style={muted}>
          On. Signing in asks for a code from your authenticator app. {codesLeft} of 10 recovery codes left.
          To turn it off, enter a code from your app or a recovery code.
        </p>
        <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          {codeBox("Code", "123456")}
          <button type="submit" style={quiet} disabled={pending || !code.trim()}>
            {pending ? "Turning off" : "Turn off"}
          </button>
        </div>
        {errorLine}
      </form>
    );
  }

  if (setup) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run({ action: "enable", code }, (data) => {
            setSetup(null);
            setEnabled(true);
            setCodesLeft(data.recoveryCodes?.length ?? 10);
            setRecoveryCodes(data.recoveryCodes ?? []);
          });
        }}
      >
        <p style={muted}>
          Scan this with an authenticator app (1Password, Google Authenticator, Authy or similar), then enter the
          6-digit code it shows.
        </p>
        <div
          aria-label="QR code for your authenticator app"
          role="img"
          style={{ width: 200, height: 200, background: "#fff", marginBottom: 10 }}
          dangerouslySetInnerHTML={{ __html: setup.qrSvg }}
        />
        <p style={{ ...muted, marginBottom: 14 }}>
          Can&apos;t scan? Type this key into the app:{" "}
          <code style={{ fontSize: 14, wordBreak: "break-all" }}>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
        </p>
        <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          {codeBox("Code from the app", "123456")}
          <button type="submit" style={button} disabled={pending || !code.trim()}>
            {pending ? "Checking" : "Turn on"}
          </button>
          <button type="button" style={quiet} onClick={() => setSetup(null)}>
            Cancel
          </button>
        </div>
        {errorLine}
      </form>
    );
  }

  return (
    <div>
      <p style={muted}>
        Off. We strongly recommend turning it on: after your password, sign-in asks for a code from an app on your
        phone, so a leaked password alone cannot open your account.
      </p>
      <button
        type="button"
        style={button}
        disabled={pending}
        onClick={() =>
          void run({ action: "setup" }, (data) => {
            if (data.secret && data.qrSvg) setSetup({ secret: data.secret, qrSvg: data.qrSvg });
          })
        }
      >
        {pending ? "Setting up" : "Set up two-step sign-in"}
      </button>
      {errorLine}
    </div>
  );
}
