import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { featurePages } from "@/lib/feature-content";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import { getHandbookArticle } from "@/lib/production-handbook";
import {
  libraryTemplateFor,
  productionTemplatePages,
  templateCanonical,
} from "@/lib/production-templates";
import { buildTemplateWorkbook } from "@/lib/production-templates/workbook";
import {
  GET,
  dynamic,
  dynamicParams,
  generateStaticParams,
} from "../../app/production-resources/templates/[slug]/download/route";

const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

function sourceStrings(librarySlug: string): string[] {
  const full = getProductionDocumentTemplate(librarySlug);
  assert.ok(full, `missing library template ${librarySlug}`);
  return [full.source.id, full.source.filename, full.source.sha256];
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    return JSON.stringify(value);
  }
  return String(value);
}

function allCellText(sheet: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  sheet.eachRow((row) => row.eachCell((cell) => out.push(cellText(cell.value))));
  return out;
}

function labelsOf(template: ReturnType<typeof libraryTemplateFor>): string[] {
  const labels: string[] = [];
  for (const section of template.sections) {
    for (const field of section.fields) {
      labels.push(field.label);
      for (const column of field.columns ?? []) labels.push(column.label);
    }
  }
  return labels;
}

test("content contract", () => {
  assert.equal(productionTemplatePages.length, 4);
  assert.equal(new Set(productionTemplatePages.map((p) => p.slug)).size, 4);
  const featureSlugs = new Set(featurePages.map((f) => f.slug));
  for (const page of productionTemplatePages) {
    assert.ok(getProductionDocumentTemplate(page.librarySlug), `${page.slug} librarySlug`);
    assert.ok(getHandbookArticle(page.handbookSlug), `${page.slug} handbookSlug`);
    assert.ok(featureSlugs.has(page.featureSlug), `${page.slug} featureSlug`);
    assert.ok(page.sheetName.length <= 31, `${page.slug} sheetName length`);
    assert.ok(!/[[\]:*?/\\]/.test(page.sheetName), `${page.slug} sheetName characters`);
    assert.equal(page.steps.length, 5, `${page.slug} steps`);
    assert.ok(page.faqs.length >= 3, `${page.slug} faqs`);
    const json = JSON.stringify(page);
    assert.ok(!json.includes("$"), `${page.slug} contains a dollar sign`);
    assert.ok(!json.includes(EM_DASH), `${page.slug} contains an em dash`);
    assert.ok(!json.includes(EN_DASH), `${page.slug} contains an en dash`);
    assert.ok(
      page.metaTitle.length <= 65,
      `${page.slug} metaTitle length ${page.metaTitle.length}: ${page.metaTitle}`,
    );
    assert.ok(
      page.description.length >= 100 && page.description.length <= 170,
      `${page.slug} description length ${page.description.length}: ${page.description}`,
    );
  }
});

test("public template never carries the internal source record", () => {
  for (const page of productionTemplatePages) {
    const strings = sourceStrings(page.librarySlug);
    const pub = libraryTemplateFor(page);
    assert.ok(!("source" in pub), `${page.slug} has a source key`);
    const json = JSON.stringify(pub);
    for (const value of strings) assert.ok(!json.includes(value), `${page.slug} leaks ${value}`);
  }
});

test("workbook read-back", async () => {
  for (const page of productionTemplatePages) {
    const template = libraryTemplateFor(page);
    const buffer = await buildTemplateWorkbook(template, {
      sheetName: page.sheetName,
      title: page.title,
      pageUrl: templateCanonical(page.slug),
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet(page.sheetName);
    assert.ok(sheet, `${page.slug} sheet`);
    const texts = allCellText(sheet);
    for (const label of labelsOf(template)) {
      assert.ok(texts.includes(label), `${page.slug} missing label ${label}`);
    }
    const meta = [
      workbook.creator,
      workbook.title,
      workbook.subject,
      workbook.keywords,
      workbook.description,
      workbook.company,
    ].filter(Boolean);
    for (const value of sourceStrings(page.librarySlug)) {
      for (const text of [...texts, ...meta]) {
        assert.ok(!text.includes(value), `${page.slug} workbook leaks ${value}`);
      }
    }
  }
});

test("COI status write-in cell has list validation", async () => {
  const page = productionTemplatePages.find(
    (p) => p.librarySlug === "starter-certificate-of-insurance-request",
  );
  assert.ok(page);
  const buffer = await buildTemplateWorkbook(libraryTemplateFor(page), {
    sheetName: page.sheetName,
    title: page.title,
    pageUrl: templateCanonical(page.slug),
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.getWorksheet(page.sheetName);
  assert.ok(sheet);
  let found = false;
  sheet.eachRow((row) => {
    if (cellText(row.getCell(1).value) === "Status") {
      const validation = row.getCell(2).dataValidation;
      assert.equal(validation?.type, "list");
      assert.ok(JSON.stringify(validation?.formulae).includes("Verified"));
      found = true;
    }
  });
  assert.ok(found, "Status row not found");
});

test("download route", async () => {
  assert.equal(dynamic, "force-static");
  assert.equal(dynamicParams, false);
  assert.deepEqual(
    generateStaticParams().map((p) => p.slug),
    productionTemplatePages.map((p) => p.slug),
  );
  const ok = await GET(new Request("http://localhost/x"), {
    params: Promise.resolve({ slug: "call-sheet-template" }),
  });
  assert.equal(ok.status, 200);
  assert.equal(
    ok.headers.get("content-type"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  assert.equal(
    ok.headers.get("content-disposition"),
    'attachment; filename="call-sheet-template.xlsx"',
  );
  assert.equal(ok.headers.get("x-robots-tag"), "noindex");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await ok.arrayBuffer()) as unknown as ArrayBuffer);
  assert.ok(workbook.getWorksheet("Call Sheet"));
  const missing = await GET(new Request("http://localhost/x"), {
    params: Promise.resolve({ slug: "no-such-template" }),
  });
  assert.equal(missing.status, 404);
});

/** Every local file reachable from `entry` through static imports, following
 * "@/..." and relative specifiers. Package imports are not followed. */
function localImportGraph(entry: string): Set<string> {
  const root = process.cwd();
  const seen = new Set<string>();
  const queue = [path.resolve(root, entry)];
  const specifier = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s+["']([^"']+)["']/gm;
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(specifier)) {
      const spec = match[1] ?? match[2] ?? match[3];
      const base = spec.startsWith("@/")
        ? path.join(root, spec.slice(2))
        : spec.startsWith(".")
          ? path.resolve(path.dirname(file), spec)
          : null;
      if (!base) continue;
      const resolved = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")].find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
      );
      if (resolved) queue.push(resolved);
    }
  }
  return seen;
}

test("the client workbench never imports the document library", () => {
  // template-workbench.tsx runs in the browser. Reaching the library (or the
  // page records, which import it) through any chain of imports would bundle
  // every template's internal source record into public JavaScript. It must
  // take the stripped template as a prop instead.
  const entry = "app/production-resources/templates/template-workbench.tsx";
  assert.match(readFileSync(entry, "utf8"), /^"use client";/);
  const forbidden = [
    "lib/production-document-library.ts",
    "lib/production-templates/index.ts",
    "lib/production-templates/workbook.ts",
  ].map((file) => path.resolve(process.cwd(), file));

  // The walker must be able to see the library when it is reachable, or a
  // pass below would prove nothing.
  assert.ok(localImportGraph("lib/production-templates/index.ts").has(forbidden[0]));

  const graph = localImportGraph(entry);
  assert.ok(graph.size > 3, "the walker followed the workbench's imports");
  for (const file of forbidden) {
    assert.ok(!graph.has(file), `template-workbench.tsx reaches ${path.relative(process.cwd(), file)}`);
  }
});
