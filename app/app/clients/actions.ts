/**
 * CRM write actions (phase 3). Each mutation enters the tenant scope through
 * the auth seam (withAppTenant with { write: true }) so tenancy AND the
 * plan/billing write gate apply: SUSPENDED / CANCELED tenants stay readable
 * but a create throws TenantNotWritableError (HTTP 402) before any row lands.
 *
 * Money: opportunity values are typed in DOLLARS in the UI and converted to
 * integer cents here (lib/money dollarsToCents) before createOpportunity ever
 * sees them. Floats never reach the domain layer; invalid or negative input is
 * rejected with a friendly message surfaced back through useActionState.
 *
 * A "use server" module may only export async functions, so the shared result
 * shape lives as a private type and is re-declared structurally by the client
 * forms (app/app/clients/ClientForms.tsx).
 */
"use server";

import { revalidatePath } from "next/cache";
import { withAppTenant } from "@/lib/app-auth";
import { createClient, createContact, createOpportunity } from "@/lib/crm";
import { dollarsToCents } from "@/lib/money";

type FormState = { ok: boolean; error: string | null };

const OPPORTUNITY_STAGES = ["LEAD", "QUALIFYING", "PROPOSAL", "WON", "LOST"] as const;
type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

/** Reads a trimmed string field, or "" when absent. */
function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Reads a field and returns null when blank (for optional columns). */
function optionalField(formData: FormData, name: string): string | null {
  return field(formData, name) || null;
}

/**
 * Dollars string (blank, "5000", or "$5,000") to integer cents, or null when
 * blank. Throws a friendly Error on non-dollar text or a negative amount; the
 * caller converts that to a returned error state.
 */
function dollarsFieldToCents(formData: FormData, name: string): number | null {
  const raw = field(formData, name);
  if (!raw) return null;
  let cents: number;
  try {
    cents = dollarsToCents(raw);
  } catch {
    throw new Error(`Enter a dollar amount like 5,000 or 5000 (got "${raw}").`);
  }
  if (cents < 0) throw new Error("Enter a positive dollar amount.");
  return cents;
}

function normalizeStage(formData: FormData): OpportunityStage {
  const raw = field(formData, "stage");
  return (OPPORTUNITY_STAGES as readonly string[]).includes(raw)
    ? (raw as OpportunityStage)
    : "LEAD";
}

/** Surfaces a domain/seam error message, falling back to a calm generic line. */
function toMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Please try again.";
}

export async function createClientAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const name = field(formData, "name");
  if (!name) return { ok: false, error: "Enter a client name." };
  try {
    await withAppTenant(() => createClient({ name }), { write: true });
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
  revalidatePath("/app/clients");
  return { ok: true, error: null };
}

export async function createContactAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const clientId = field(formData, "clientId");
  if (!clientId) return { ok: false, error: "Missing client reference." };
  const name = field(formData, "name");
  if (!name) return { ok: false, error: "Enter a contact name." };
  try {
    await withAppTenant(
      () =>
        createContact({
          clientId,
          name,
          email: optionalField(formData, "email"),
          phone: optionalField(formData, "phone"),
          role: optionalField(formData, "role"),
        }),
      { write: true }
    );
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
  revalidatePath(`/app/clients/${clientId}`);
  return { ok: true, error: null };
}

export async function createOpportunityAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const clientId = field(formData, "clientId");
  if (!clientId) return { ok: false, error: "Missing client reference." };
  const title = field(formData, "title");
  if (!title) return { ok: false, error: "Enter an opportunity title." };

  // Parse money BEFORE entering the write seam so bad input never runs the
  // billing gate or touches the database.
  let valueLowCents: number | null;
  let valueHighCents: number | null;
  try {
    valueLowCents = dollarsFieldToCents(formData, "valueLow");
    valueHighCents = dollarsFieldToCents(formData, "valueHigh");
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }

  try {
    await withAppTenant(
      () =>
        createOpportunity({
          clientId,
          title,
          stage: normalizeStage(formData),
          valueLowCents,
          valueHighCents,
        }),
      { write: true }
    );
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
  revalidatePath(`/app/clients/${clientId}`);
  return { ok: true, error: null };
}
