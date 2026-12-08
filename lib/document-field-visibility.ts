import type { FieldDefinition } from "@/lib/document-types";

export function isDocumentFieldVisible(
  field: FieldDefinition,
  formData: Record<string, unknown>,
): boolean {
  if (!field.showIf) return true;
  const currentValue = formData[field.showIf.field];
  const allowedValues = Array.isArray(field.showIf.equals)
    ? field.showIf.equals
    : [field.showIf.equals];
  return allowedValues.includes(String(currentValue ?? ""));
}
