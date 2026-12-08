"use client";

import { useMemo, useState } from "react";
import ProductionDocumentFields from "@/components/documents/ProductionDocumentFields";
import { captureGrowthEvent } from "@/components/growth/GrowthAnalytics";
import site from "@/components/marketing/site.module.css";
import { buildProductionDocumentHtml } from "@/lib/production-document-export";
import type {
  ProductionDocumentSchema,
  ProductionDocumentValues,
} from "@/lib/production-document-library-types";
import styles from "./templates.module.css";

export function TemplateWorkbench({
  template,
  slug,
}: {
  template: ProductionDocumentSchema;
  slug: string;
}) {
  const [values, setValues] = useState<ProductionDocumentValues>({});
  // The library marks fields a saved in-app document must have. A blank
  // template a visitor prints has no such rule, so the public form drops the
  // "Required" tags instead of implying the PDF will refuse to print.
  const formTemplate = useMemo<ProductionDocumentSchema>(
    () => ({
      ...template,
      sections: template.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) => ({
          ...field,
          required: false,
          columns: field.columns?.map((column) => ({ ...column, required: false })),
        })),
      })),
    }),
    [template],
  );

  function print() {
    const html = buildProductionDocumentHtml(template, values, {
      status: "DRAFT",
      statusLabel: "Free template from production-engine.com",
    });
    captureGrowthEvent("growth_cta_click", {
      cta_id: `template_print_${slug}`,
      cta_position: "workbench",
      template_slug: slug,
    });
    const frame = document.createElement("iframe");
    frame.title = "Print production document";
    frame.style.cssText =
      "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0";
    frame.srcdoc = html;
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    };
    document.body.appendChild(frame);
  }

  function clear() {
    if (window.confirm("Clear everything you have typed?")) setValues({});
  }

  return (
    <div className={styles.workbenchWrap}>
      <div className={`admin-paper ${styles.workbench}`}>
        <ProductionDocumentFields
          template={formTemplate}
          values={values}
          onChange={setValues}
          headingLevel={3}
        />
      </div>
      <div className={styles.workbenchActions}>
        <button
          type="button"
          onClick={print}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          Print or save as PDF
        </button>
        <button
          type="button"
          onClick={clear}
          className={`${site.button} ${site.buttonSecondary}`}
        >
          Clear the form
        </button>
      </div>
    </div>
  );
}
