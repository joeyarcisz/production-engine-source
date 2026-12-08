export type ProductionCellType = "text" | "textarea" | "number" | "currency" | "date" | "time" | "email" | "url" | "select" | "checkbox";

export interface ProductionDocumentColumn {
  name: string;
  label: string;
  type: ProductionCellType;
  required?: boolean;
  options?: string[];
  helpText?: string;
  /** Computed from other columns in this row, evaluated in column order. */
  calculation?: { operation: "multiply" | "subtract" | "sum"; fields: string[] };
}

export interface ProductionDocumentField extends Omit<ProductionDocumentColumn, "type"> {
  type: ProductionCellType | "table";
  columns?: ProductionDocumentColumn[];
}

export interface ProductionDocumentSection {
  title: string;
  description?: string;
  fields: ProductionDocumentField[];
}

export interface ProductionDocumentTemplate {
  slug: string;
  name: string;
  description: string;
  category: string;
  storageCategory: "LEGAL" | "PRODUCTION" | "FINANCIAL" | "CREW" | "INSURANCE" | "COMPLIANCE" | "DELIVERY" | "POST" | "REFERENCE";
  keywords: string[];
  source: { id: string; filename: string; sha256: string };
  version: 1;
  requiresAgreementText?: boolean;
  sections: ProductionDocumentSection[];
}

/** A template as the form, print and export code use it: everything except the internal `source` record. */
export type ProductionDocumentSchema = Omit<ProductionDocumentTemplate, "source">;

export type ProductionDocumentValues = Record<string, unknown>;
export type ProductionDocumentRow = Record<string, string | number | boolean>;
