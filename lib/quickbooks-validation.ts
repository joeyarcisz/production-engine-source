export type ValidationResult = { ok: true } | { ok: false; errors: string[] };
const money = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.round(value * 100) === value * 100;
const ref = (value: unknown) => !!value && typeof value === "object" && typeof (value as { value?: unknown }).value === "string";

export function validateClientInvoicePayload(value: unknown): ValidationResult {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["Invoice payload must be an object"] };
  const p = value as Record<string, unknown>;
  if (typeof p.DocNumber !== "string" || !p.DocNumber.trim()) errors.push("DocNumber is required");
  if (!ref(p.CustomerRef)) errors.push("CustomerRef.value is required");
  if (!Array.isArray(p.Line) || !p.Line.length) errors.push("At least one invoice line is required");
  for (const [index, raw] of (Array.isArray(p.Line) ? p.Line : []).entries()) {
    const line = raw as Record<string, unknown>;
    if (line.DetailType !== "SalesItemLineDetail" || !money(line.Amount) || !ref((line.SalesItemLineDetail as Record<string, unknown> | undefined)?.ItemRef)) errors.push(`Line[${index}] must be a cents-exact posting line with ItemRef`);
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

export function validateCrewBillPayload(value: unknown): ValidationResult {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["Bill payload must be an object"] };
  const p = value as Record<string, unknown>;
  if (typeof p.DocNumber !== "string" || !p.DocNumber.trim()) errors.push("DocNumber is required");
  if (!ref(p.VendorRef)) errors.push("VendorRef.value is required");
  for (const [index, raw] of (Array.isArray(p.Line) ? p.Line : []).entries()) {
    const line = raw as Record<string, unknown>;
    if (line.DetailType !== "AccountBasedExpenseLineDetail" || !money(line.Amount) || !ref((line.AccountBasedExpenseLineDetail as Record<string, unknown> | undefined)?.AccountRef)) errors.push(`Line[${index}] must be a cents-exact expense line with AccountRef`);
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}
