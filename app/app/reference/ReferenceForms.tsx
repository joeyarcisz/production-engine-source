"use client";

/**
 * Client-side reference-data form (phase 4). A thin wrapper over the vendor
 * create server action in app/app/reference/actions.ts, driven by React 19
 * useActionState so it shows inline validation / billing errors and a pending
 * state without any page chrome of its own. On success the form resets and the
 * action's revalidatePath refreshes the list the page renders.
 *
 * Vendors only: locations and network stay read-only in this pass.
 *
 * FormState is re-declared here structurally (a "use server" module cannot
 * export a non-function), matching the action return shape.
 */
import { useActionState, useEffect, useRef } from "react";
import { createVendorAction } from "./actions";

type FormState = { ok: boolean; error: string | null };
const EMPTY: FormState = { ok: false, error: null };

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  background: "var(--color-card)",
  border: "1px solid var(--color-card-border)",
  borderRadius: 6,
  color: "var(--color-steel)",
  fontFamily: "var(--font-body)",
  fontSize: 14,
};

const buttonStyle: React.CSSProperties = {
  padding: "9px 18px",
  background: "#2f2922",
  color: "#fffaf2",
  border: "none",
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "var(--font-heading)",
  textTransform: "uppercase",
  letterSpacing: "0.05em",
};

const errorStyle: React.CSSProperties = {
  color: "#ff8a8a",
  fontSize: 13,
  margin: "8px 0 0",
};

export function AddVendorForm() {
  const [state, formAction, pending] = useActionState(createVendorAction, EMPTY);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  return (
    <form
      ref={ref}
      action={formAction}
      style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}
    >
      <div style={{ flex: "1 1 220px" }}>
        <input
          name="name"
          placeholder="Vendor name"
          aria-label="Vendor name"
          required
          style={inputStyle}
        />
      </div>
      <div style={{ flex: "1 1 180px" }}>
        <input
          name="category"
          placeholder="Category (optional)"
          aria-label="Vendor category"
          style={inputStyle}
        />
      </div>
      <button type="submit" disabled={pending} style={buttonStyle}>
        {pending ? "Adding..." : "Add vendor"}
      </button>
      {state.error ? (
        <p style={{ ...errorStyle, flexBasis: "100%" }}>{state.error}</p>
      ) : null}
    </form>
  );
}
