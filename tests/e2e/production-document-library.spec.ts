import { expect, test, type Page } from "@playwright/test";
import type {
  ProductionCellType,
  ProductionDocumentColumn,
  ProductionDocumentTemplate,
  ProductionDocumentValues,
} from "../../lib/production-document-library-types";
import {
  PRODUCTION_DOCUMENT_TEMPLATES,
  getProductionDocumentTemplate,
} from "../../lib/production-document-library";
import {
  gotoApp,
  requireEnv,
  seedFixture,
  signIn,
  skipUnless,
} from "./helpers/env";

type ApiResult<T> = { status: number; body: T };

async function apiJson<T>(
  page: Page,
  path: string,
  method = "GET",
  body?: unknown,
): Promise<ApiResult<T>> {
  return page.evaluate(
    async ({ target, requestMethod, requestBody }) => {
      const response = await fetch(target, {
        method: requestMethod,
        credentials: "same-origin",
        headers: {
          accept: "application/json",
          ...(requestBody === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        body:
          requestBody === undefined ? undefined : JSON.stringify(requestBody),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text ? JSON.parse(text) : null,
      };
    },
    { target: path, requestMethod: method, requestBody: body },
  );
}

function sampleValue(
  type: ProductionCellType,
  name: string,
  options?: string[],
): string | number | boolean {
  if (type === "checkbox") return true;
  if (type === "number" || type === "currency") return 2;
  if (type === "date") return "2026-09-20";
  if (type === "time") return "09:30";
  if (type === "email") return "catalog-e2e@example.invalid";
  if (type === "url") return "https://example.invalid/catalog-e2e";
  if (type === "select") return options?.[0] ?? "";
  return `E2E ${name}`;
}

function sampleRow(columns: ProductionDocumentColumn[]) {
  return Object.fromEntries(
    columns
      .filter((column) => !column.calculation)
      .map((column) => [
        column.name,
        sampleValue(column.type, column.name, column.options),
      ]),
  );
}

function completedValues(
  template: ProductionDocumentTemplate,
  runId: string,
): ProductionDocumentValues {
  const values: ProductionDocumentValues = {};
  for (const field of template.sections.flatMap((section) => section.fields)) {
    if (field.name === "documentTitle") {
      values[field.name] = `${runId} ${template.name}`;
    } else if (field.name === "documentDate") {
      values[field.name] = "2026-09-20";
    } else if (field.name === "preparedBy") {
      values[field.name] = "Production Document E2E";
    } else if (field.type === "table") {
      values[field.name] = [sampleRow(field.columns ?? [])];
    } else {
      values[field.name] = sampleValue(field.type, field.name, field.options);
    }
  }
  return values;
}

async function downloadedText(page: Page, action: () => Promise<void>) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    action(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

test.describe("production document starter library", () => {
  test("library and Shot List survive create, reopen, complete, edit, failure, and download", async ({
    page,
  }, testInfo) => {
    skipUnless("tenantA", "testDb", "seedFixture");
    test.setTimeout(240_000);
    const fixture = seedFixture();
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    await gotoApp(page, "/app/documents");
    await expect(page.getByRole("heading", { name: "My documents" })).toBeVisible();
    await expect(page.locator("[data-template-slug]")).toHaveCount(0);
    await page.getByRole("button", { name: "Create document", exact: true }).click();
    await page.getByRole("link", { name: "Search templates", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Templates" }),
    ).toBeVisible();
    await expect(page.locator("[data-template-slug]")).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Start typing to find a template.");
    await page.getByLabel("Search templates").fill("   ");
    await expect(page.locator("[data-template-slug]")).toHaveCount(0);
    await page.getByLabel("Search templates").fill("production");
    await expect(page.locator("[data-template-slug]")).toHaveCount(6);
    await expect(page.getByRole("status")).toContainText("Refine your search");
    await page.getByLabel("Search templates").fill("");
    await expect(page.locator("[data-template-slug]")).toHaveCount(0);
    await testInfo.attach("template-search-empty", { body: await page.screenshot(), contentType: "image/png" });
    const filesSections = page.getByRole("navigation", {
      name: "Files sections",
    });
    await expect(filesSections.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(
      filesSections.getByRole("link", { name: "Templates" }),
    ).toHaveAttribute("aria-current", "page");

    await page.getByLabel("Search templates").fill("shot list");
    const shotListCard = page.locator(
      '[data-template-slug="starter-shot-list"]',
    );
    await expect(shotListCard).toBeVisible();
    await expect(
      page.locator('[data-template-slug="starter-production-budget"]'),
    ).toHaveCount(0);
    const fieldPreview = shotListCard.locator("details");
    await fieldPreview.getByText("Preview fields", { exact: false }).click();
    await expect(fieldPreview).toContainText("Shot ID");
    await expect(fieldPreview).toContainText("Framing");

    await page.getByLabel("Search templates").fill("");
    await page.getByLabel("Category").selectOption("Equipment");
    await expect(page.locator("[data-template-slug]")).toHaveCount(0);
    await page.getByLabel("Search templates").fill("equipment");
    await expect(page.getByRole("status")).toHaveText("3 matches");
    await expect(page.locator("[data-template-slug]")).toHaveCount(3);
    await page.getByLabel("Category").selectOption("");
    await page.getByLabel("Search templates").fill("shot list");

    await page
      .locator('[data-template-slug="starter-shot-list"]')
      .getByRole("link", { name: "Use Shot List template" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Shot List" }),
    ).toBeVisible();

    const title = `${testInfo.project.name} Shot List ${Date.now()}`;
    await page.getByLabel(/^Document title/).fill(title);
    await page.getByLabel(/^Prepared by/).fill("Jo Producer");
    await page.getByLabel("Project").selectOption(fixture.a.projectId);
    await page.getByRole("button", { name: "Add row" }).click();
    await page.getByLabel(/^Shot ID/).fill("A001");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForURL(/\/app\/documents\/[^/?]+$/, { timeout: 30_000 });
    const documentUrl = page.url();

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByLabel(/^Document title/)).toHaveValue(title);
    await expect(page.getByLabel(/^Prepared by/)).toHaveValue("Jo Producer");
    await expect(page.getByLabel(/^Shot ID/)).toHaveValue("A001");

    await page.getByRole("button", { name: "Complete document" }).click();
    await expect(
      page.getByRole("alert").filter({
        hasText: "Please correct the highlighted fields",
      }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Description/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await page.getByLabel(/^Description/).fill("Hero product push-in");
    await page.getByRole("button", { name: "Complete document" }).click();
    await expect(
      page.getByRole("button", { name: "Edit draft" }),
    ).toBeVisible();
    await expect(page.getByText("COMPLETED", { exact: true })).toBeVisible();
    await expect(page.getByText("Hero product push-in")).toBeVisible();

    await page.getByRole("button", { name: "Edit draft" }).click();
    const unsafeTitle = '<script>alert("x")</script> & Shot List';
    await page.getByLabel(/^Document title/).fill(unsafeTitle);

    await page.route("**/api/documents/*", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Test save failure" }),
      });
    });
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Test save failure" }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Document title/)).toHaveValue(unsafeTitle);
    await expect(page.getByLabel(/^Description/)).toHaveValue(
      "Hero product push-in",
    );

    const html = await downloadedText(page, () =>
      page.getByRole("button", { name: "Download HTML" }).click(),
    );
    expect(html).toContain(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Shot List",
    );
    expect(html).toContain("Hero product push-in");
    expect(html).not.toContain('<script>alert("x")</script>');
    expect(page.url()).toBe(documentUrl);

    const documentWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    const viewportWidth = page.viewportSize()?.width ?? documentWidth;
    expect(documentWidth).toBeLessThanOrEqual(viewportWidth + 1);
  });

  test("retrying a failed first completion reuses its created draft", async ({
    page,
  }, testInfo) => {
    skipUnless("tenantA", "testDb", "seedFixture");
    test.setTimeout(120_000);
    const fixture = seedFixture();
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );
    await gotoApp(page, "/app/documents/new?template=starter-shot-list");

    let createRequests = 0;
    let completionRequests = 0;
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && path === "/api/documents") {
        createRequests += 1;
      }
    });
    await page.route("**/api/documents/*", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      completionRequests += 1;
      if (completionRequests === 1) {
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Test completion failure" }),
        });
      }
      return route.continue();
    });

    const title = `${testInfo.project.name} retry ${Date.now()}`;
    await page.getByLabel(/^Document title/).fill(title);
    await page.getByLabel(/^Prepared by/).fill("Retry Producer");
    await page.getByLabel("Project").selectOption(fixture.a.projectId);
    await page.getByRole("button", { name: "Add row" }).click();
    await page.getByLabel(/^Shot ID/).fill("RETRY-001");
    await page.getByLabel(/^Description/).fill("Retry lifecycle shot");

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/documents",
    );
    await page.getByRole("button", { name: "Complete document" }).click();
    const createResponse = await createResponsePromise;
    const created = (await createResponse.json()) as { id: string };
    await expect(
      page.getByRole("alert").filter({ hasText: "Test completion failure" }),
    ).toBeVisible();
    expect(createRequests).toBe(1);
    expect(completionRequests).toBe(1);

    await page.getByRole("button", { name: "Complete document" }).click();
    await page.waitForURL(`/app/documents/${created.id}`, { timeout: 30_000 });
    expect(createRequests).toBe(1);
    expect(completionRequests).toBe(2);

    const completed = await apiJson<{
      id: string;
      status: string;
      formData: ProductionDocumentValues;
    }>(page, `/api/documents/${created.id}`);
    expect(completed.status).toBe(200);
    expect(completed.body.id).toBe(created.id);
    expect(completed.body.status).toBe("COMPLETED");
    expect(completed.body.formData.documentTitle).toBe(title);
  });

  test("all 50 templates persist typed values and enforce data and access boundaries", async ({
    page,
    request,
  }, testInfo) => {
    skipUnless("tenantA", "tenantB", "testDb", "seedFixture");
    test.setTimeout(300_000);
    const fixture = seedFixture();
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    const templateResponse = await apiJson<Array<{ id: string; slug: string }>>(
      page,
      "/api/documents/templates",
    );
    expect(templateResponse.status).toBe(200);
    const templateIds = new Map(
      templateResponse.body.map((template) => [template.slug, template.id]),
    );
    expect(
      PRODUCTION_DOCUMENT_TEMPLATES.every((template) =>
        templateIds.has(template.slug),
      ),
    ).toBe(true);

    const runId = `catalog-${testInfo.project.name}-${Date.now()}`;
    const created: Array<{ id: string; token: string; slug: string }> = [];
    for (const template of PRODUCTION_DOCUMENT_TEMPLATES) {
      const values = completedValues(template, runId);
      const create = await apiJson<{ id: string; token: string }>(
        page,
        "/api/documents",
        "POST",
        {
          templateId: templateIds.get(template.slug),
          projectId: fixture.a.projectId,
          formData: values,
        },
      );
      expect(create.status, `create ${template.slug}`).toBe(201);

      const complete = await apiJson<{
        id: string;
        status: string;
        formData: ProductionDocumentValues;
      }>(page, `/api/documents/${create.body.id}`, "PATCH", {
        formData: values,
        status: "COMPLETED",
      });
      expect(complete.status, `complete ${template.slug}`).toBe(200);
      expect(complete.body.status).toBe("COMPLETED");

      const reopen = await apiJson<{
        id: string;
        status: string;
        formData: ProductionDocumentValues;
        project?: { id: string } | null;
      }>(page, `/api/documents/${create.body.id}`);
      expect(reopen.status, `reopen ${template.slug}`).toBe(200);
      expect(reopen.body.formData.documentTitle).toBe(
        `${runId} ${template.name}`,
      );
      expect(complete.body.formData).toMatchObject(values);
      expect(reopen.body.formData).toEqual(complete.body.formData);
      expect(reopen.body.project?.id).toBe(fixture.a.projectId);
      for (const field of template.sections
        .flatMap((section) => section.fields)
        .filter((field) => field.type === "table")) {
        expect(
          Array.isArray(reopen.body.formData[field.name]),
          `${template.slug}.${field.name} must reopen as rows`,
        ).toBe(true);
      }
      created.push({
        id: create.body.id,
        token: create.body.token,
        slug: template.slug,
      });
    }
    expect(created).toHaveLength(50);

    const firstTemplate = PRODUCTION_DOCUMENT_TEMPLATES[0]!;
    const firstDocument = created[0]!;
    const revisedValues = {
      ...completedValues(firstTemplate, runId),
      documentTitle: `${runId} revised ${firstTemplate.name}`,
    };
    const reopenedDraft = await apiJson<{
      status: string;
      completedAt: string | null;
      formData: ProductionDocumentValues;
    }>(page, `/api/documents/${firstDocument.id}`, "PATCH", {
      formData: revisedValues,
    });
    expect(reopenedDraft.status).toBe(200);
    expect(reopenedDraft.body.status).toBe("DRAFT");
    expect(reopenedDraft.body.completedAt).toBeNull();
    expect(reopenedDraft.body.formData.documentTitle).toBe(
      revisedValues.documentTitle,
    );

    const persistedDraft = await apiJson<{
      status: string;
      completedAt: string | null;
      formData: ProductionDocumentValues;
    }>(page, `/api/documents/${firstDocument.id}`);
    expect(persistedDraft.status).toBe(200);
    expect(persistedDraft.body.status).toBe("DRAFT");
    expect(persistedDraft.body.completedAt).toBeNull();
    expect(persistedDraft.body.formData.documentTitle).toBe(
      revisedValues.documentTitle,
    );

    const shotList = getProductionDocumentTemplate("starter-shot-list");
    expect(shotList).toBeTruthy();
    const malformed = await apiJson<{ error: string }>(
      page,
      "/api/documents",
      "POST",
      {
        templateId: templateIds.get("starter-shot-list"),
        formData: {
          documentTitle: "Malformed shot list",
          documentDate: "2026-09-20",
          preparedBy: "E2E",
          shots: "not rows",
        },
      },
    );
    expect(malformed.status).toBe(400);
    expect(malformed.body.error).toMatch(/check the document fields/i);

    const protectedDocument = created[0]!;
    const share = await apiJson<{ error: string }>(
      page,
      `/api/documents/${protectedDocument.id}/share`,
      "POST",
      {},
    );
    expect(share.status).toBe(400);
    expect(share.body.error).toBe(
      "Internal documents cannot be shared publicly",
    );

    const privatePage = await request.get(`/d/${protectedDocument.token}`);
    expect(privatePage.status()).toBe(404);
    const privateSign = await request.post(
      `/api/doc/${protectedDocument.token}/sign`,
      { data: { name: "Private document signer" } },
    );
    expect(privateSign.status()).toBe(404);

    await page.context().clearCookies();
    await signIn(
      page,
      requireEnv("E2E_TENANT_B_EMAIL"),
      requireEnv("E2E_TENANT_B_PASSWORD"),
    );
    const crossTenantGet = await apiJson<{ error: string }>(
      page,
      `/api/documents/${protectedDocument.id}`,
    );
    expect(crossTenantGet.status).toBe(404);
    expect(crossTenantGet.body.error).toBe("Document not found");

    const crossTenantPatch = await apiJson<{ error: string }>(
      page,
      `/api/documents/${protectedDocument.id}`,
      "PATCH",
      { status: "DRAFT", formData: { documentTitle: "Tenant B write" } },
    );
    expect(crossTenantPatch.status).toBe(404);
    expect(crossTenantPatch.body.error).toBe("Document not found");
  });
});
