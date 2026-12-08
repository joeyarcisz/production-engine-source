"use client";

/**
 * The personalized header on a crew/cast member's call sheet view (/cs/[token]).
 * Leads with THEIR call time and a single "Confirm I'll be there" tap that POSTs
 * to the public confirm endpoint. This is the SetHero-beating touch: each person
 * lands on their own call, not a shared document, and confirms in one tap.
 *
 * Inline styles (not Tailwind) so it renders correctly regardless of the public
 * page's CSS, and hides itself in print.
 */
import { useState } from "react";

type ConfirmState = "idle" | "saving" | "confirmed" | "error";

export function CallSheetConfirmBar({
  token,
  firstName,
  personalCall,
  generalCall,
  isPersonal,
  initialConfirmed,
  confirmPath,
}: {
  token: string;
  firstName: string;
  personalCall: string;
  generalCall: string;
  isPersonal: boolean;
  initialConfirmed: boolean;
  /**
   * Public confirm endpoint to POST to. Defaults to the crew call-sheet route.
   * Talent call sheets pass `/api/tcs/public/${token}/confirm` so the same bar
   * serves both surfaces without a forked component.
   */
  confirmPath?: string;
}) {
  const [state, setState] = useState<ConfirmState>(
    initialConfirmed ? "confirmed" : "idle",
  );

  async function confirm() {
    setState("saving");
    try {
      const res = await fetch(confirmPath ?? `/api/cs/public/${token}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "confirmed" }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState("confirmed");
    } catch {
      setState("error");
    }
  }

  return (
    <div
      className="cs-confirm-bar"
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        background: "#0A0A0A",
        color: "#E0E0E0",
        padding: "14px 18px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        borderBottom: "1px solid #303030",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <style>{`@media print { .cs-confirm-bar { display: none !important; } }`}</style>

      <div style={{ lineHeight: 1.35 }}>
        <div
          style={{
            fontSize: 11,
            letterSpacing: 2,
            textTransform: "uppercase",
            color: "#999",
          }}
        >
          {firstName ? `${firstName}, your call` : "Your call"}
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, color: "#ffffff" }}>
          {personalCall || "TBD"}
          {isPersonal ? (
            <span
              style={{
                fontSize: 12,
                fontWeight: 400,
                color: "#999",
                marginLeft: 8,
              }}
            >
              general call {generalCall}
            </span>
          ) : null}
        </div>
      </div>

      {state === "confirmed" ? (
        <span
          style={{
            background: "#16331f",
            color: "#5bd07f",
            border: "1px solid #2c6b41",
            borderRadius: 999,
            padding: "8px 16px",
            fontSize: 13,
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          ✓ Confirmed
        </span>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {state === "error" ? (
            <span style={{ color: "#e8a0a0", fontSize: 12 }}>
              Could not save, try again.
            </span>
          ) : null}
          <button
            type="button"
            onClick={confirm}
            disabled={state === "saving"}
            style={{
              background: "#ffffff",
              color: "#0A0A0A",
              border: "none",
              borderRadius: 4,
              padding: "12px 22px",
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: 1,
              textTransform: "uppercase",
              whiteSpace: "nowrap",
              cursor: state === "saving" ? "default" : "pointer",
              opacity: state === "saving" ? 0.6 : 1,
            }}
          >
            {state === "saving" ? "Saving…" : "Confirm I'll be there"}
          </button>
        </div>
      )}
    </div>
  );
}
