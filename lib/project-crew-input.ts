const MAX_CREW_RATE_CENTS = 2_147_483_647;

export function projectCrewInputError(
  body: unknown,
  mode: "create" | "update",
): string | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return "Send crew details as a JSON object.";
  }

  const values = body as Record<string, unknown>;
  for (const [key, label] of [["name", "Name"], ["role", "Role"]] as const) {
    const value = values[key];
    if (mode === "create" || value !== undefined) {
      if (typeof value !== "string" || !value.trim()) return `${label} is required`;
    }
  }

  for (const [key, label] of [["notes", "Notes"], ["crewMemberId", "Crew directory ID"]] as const) {
    const value = values[key];
    if (value != null && typeof value !== "string") return `${label} must be text or null.`;
  }

  for (const [key, label] of [["dayRate", "Day rate"], ["kitFee", "Kit fee"]] as const) {
    const value = values[key];
    if (value == null) continue;
    if ((typeof value !== "number" && typeof value !== "string")
      || (typeof value === "string" && !value.trim())) {
      return `${label} must be a nonnegative number or null.`;
    }
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      return `${label} must be a nonnegative number or null.`;
    }
    const cents = Math.round(amount * 100);
    if (!Number.isSafeInteger(cents) || cents > MAX_CREW_RATE_CENTS) {
      return `${label} is too large to save.`;
    }
  }

  return null;
}
