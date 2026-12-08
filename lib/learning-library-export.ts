const SECTIONS = [
  ["What worked", "whatWorked"],
  ["What failed", "whatFailed"],
  ["Hidden multiplier", "hiddenMultiplier"],
  ["Pricing assumption that was wrong", "pricingAssumptionWrong"],
  ["What changes next time", "whatChangesNextTime"],
] as const;

export interface LearningLibraryInput {
  projectId: string;
  projectName: string;
  whatWorked: string | null;
  whatFailed: string | null;
  hiddenMultiplier: string | null;
  pricingAssumptionWrong: string | null;
  whatChangesNextTime: string | null;
}

export function learningLibrarySlug(projectId: string): string {
  const safeProjectId = projectId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `project-${safeProjectId}-learning`;
}

export function learningLibraryTitle(projectName: string): string {
  return `${projectName} - Production Learnings`;
}

export function learningLibraryHtml(input: LearningLibraryInput): string {
  const sections = SECTIONS.flatMap(([label, key]) => {
    const value = input[key]?.trim();
    if (!value) return [];
    return [
      `<section><h2>${escapeHtml(label)}</h2><p>${escapeHtml(value).replace(/\n/g, "<br>")}</p></section>`,
    ];
  });

  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(learningLibraryTitle(input.projectName))}</title>`,
    "<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:0 auto;padding:40px;color:#2f2922;background:#fffaf2;line-height:1.6}h1{font-size:28px}h2{font-size:18px;margin-top:32px;border-bottom:1px solid #d8cdbb;padding-bottom:8px}p{white-space:normal}</style>",
    "</head><body>",
    `<h1>${escapeHtml(learningLibraryTitle(input.projectName))}</h1>`,
    `<p>Project ID: ${escapeHtml(input.projectId)}</p>`,
    ...sections,
    "</body></html>",
  ].join("");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
