"use client";

/**
 * Client-side CRM forms (phase 3). Thin wrappers over the server actions in
 * app/app/clients/actions.ts, driven by React 19 useActionState so each form
 * shows inline validation / billing errors and a pending state without any
 * page chrome of its own. On success the form resets and the server action's
 * revalidatePath refreshes the list the page renders.
 *
 * FormState is re-declared here structurally (a "use server" module cannot
 * export a non-function), matching the action return shape.
 */
import { useActionState, useEffect, useRef } from "react";
import {
  createClientAction,
  createContactAction,
  createOpportunityAction,
} from "./actions";
import { STAGE_LABELS } from "@/lib/people/opportunity-stage";

type FormState = { ok: boolean; error: string | null };
const EMPTY: FormState = { ok: false, error: null };

const OPPORTUNITY_STAGES = ["LEAD", "QUALIFYING", "PROPOSAL", "WON", "LOST"] as const;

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

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  color: "var(--color-muted)",
  marginBottom: 4,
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

function Field({
  label,
  name,
  type = "text",
  placeholder,
  required,
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label style={{ display: "block" }}>
      <span style={labelStyle}>{label}</span>
      <input
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
        style={inputStyle}
      />
    </label>
  );
}

export function NewClientForm() {
  const [state, formAction, pending] = useActionState(createClientAction, EMPTY);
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
      <div style={{ flex: "1 1 260px" }}>
        <input
          name="name"
          placeholder="New client name"
          aria-label="New client name"
          required
          style={inputStyle}
        />
        {state.error ? <p style={errorStyle}>{state.error}</p> : null}
      </div>
      <button type="submit" disabled={pending} style={buttonStyle}>
        {pending ? "Adding..." : "New client"}
      </button>
    </form>
  );
}

export function AddContactForm({ clientId }: { clientId: string }) {
  const [state, formAction, pending] = useActionState(createContactAction, EMPTY);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} action={formAction} style={{ marginTop: 16 }}>
      <input type="hidden" name="clientId" value={clientId} />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
        }}
      >
        <Field label="Name" name="name" placeholder="Contact name" required />
        <Field label="Email" name="email" type="email" placeholder="name@company.com" />
        <Field label="Phone" name="phone" placeholder="Optional" />
        <Field label="Role" name="role" placeholder="Producer, marketing lead, ..." />
      </div>
      {state.error ? <p style={errorStyle}>{state.error}</p> : null}
      <button type="submit" disabled={pending} style={{ ...buttonStyle, marginTop: 12 }}>
        {pending ? "Saving..." : "Add contact"}
      </button>
    </form>
  );
}

export function AddOpportunityForm({ clientId }: { clientId: string }) {
  const [state, formAction, pending] = useActionState(createOpportunityAction, EMPTY);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} action={formAction} style={{ marginTop: 16 }}>
      <input type="hidden" name="clientId" value={clientId} />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
        }}
      >
        <Field label="Title" name="title" placeholder="Opportunity title" required />
        <label style={{ display: "block" }}>
          <span style={labelStyle}>Stage</span>
          <select name="stage" defaultValue="LEAD" style={inputStyle}>
            {OPPORTUNITY_STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABELS[stage]}
              </option>
            ))}
          </select>
        </label>
        <Field label="Value low (dollars)" name="valueLow" placeholder="e.g. 5,000" />
        <Field label="Value high (dollars)" name="valueHigh" placeholder="e.g. 8,000" />
      </div>
      <p style={{ fontSize: 12, color: "var(--color-muted)", margin: "8px 0 0" }}>
        Enter values in dollars. They are stored as exact cents.
      </p>
      {state.error ? <p style={errorStyle}>{state.error}</p> : null}
      <button type="submit" disabled={pending} style={{ ...buttonStyle, marginTop: 12 }}>
        {pending ? "Saving..." : "Add opportunity"}
      </button>
    </form>
  );
}
