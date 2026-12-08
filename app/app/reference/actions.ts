/**
 * Reference-data write actions (phase 4). A vendor create enters the tenant
 * scope through the auth seam (withAppTenant with { write: true }) so tenancy
 * AND the plan/billing write gate apply: SUSPENDED / CANCELED tenants stay
 * readable but a create throws TenantNotWritableError (HTTP 402) before any row
 * lands. The row is written through the SCOPED prisma client inside the seam,
 * stamped origin "TENANT" so it never masquerades as shared baseline.
 *
 * Scope note: only vendors are writable in this pass. Locations and network
 * resources are read-only here (they render their shared baseline plus any rows
 * seeded elsewhere); their add forms are a later phase.
 *
 * A "use server" module may only export async functions, so the shared result
 * shape lives as a private type and is re-declared structurally by the client
 * form (app/app/reference/ReferenceForms.tsx).
 */
"use server";

import { revalidatePath } from "next/cache";
import { withAppTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";

type FormState = { ok: boolean; error: string | null };

/** Reads a trimmed string field, or "" when absent. */
function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Surfaces a domain/seam error message, falling back to a calm generic line. */
function toMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Please try again.";
}

export async function createVendorAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const name = field(formData, "name");
  if (!name) return { ok: false, error: "Enter a vendor name." };
  const category = field(formData, "category") || null;

  try {
    await withAppTenant(
      (ctx) =>
        prisma.vendor.create({
          data: { tenantId: ctx.tenantId, name, category, origin: "TENANT" },
        }),
      { write: true }
    );
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
  revalidatePath("/app/reference");
  return { ok: true, error: null };
}
