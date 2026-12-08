import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(file, "utf8");

test("Documents carries the workspace masthead and the three ways out", () => {
  const page = read("app/app/documents/page.tsx");
  assert.match(
    page,
    /AdminPaperHeader/,
    "Documents drew its own header once and was the odd page out; the masthead is shared",
  );
  // The doors moved off the header prose. Projects and the template library
  // are rows on the one "Add paperwork" sheet the header mounts; Company files
  // is the sibling tab in the Files nav group.
  assert.match(page, /<AddPaperworkButton \/>/);
  const sheet = read("components/documents/AddPaperworkButton.tsx");
  for (const href of ["/app/production/projects", "/app/documents/templates"]) {
    assert.match(sheet, new RegExp(`href="${href}"`), `${href} is a door off this page`);
  }
  assert.match(
    read("lib/app-nav.ts"),
    /label: "Company files", href: "\/app\/library"/,
    "Company files is reached from the Files tabs",
  );
  assert.doesNotMatch(
    // The comment above the component names the greys it removed, so strip
    // comments first or the fix's own explanation trips the check.
    page.replace(/\/\*[\s\S]*?\*\//g, ""),
    /text-zinc-[3-6]00/,
    "dark-theme greys do not re-point on paper; the link out computed to about 1.4:1",
  );
});

test("new documents preserve the crew-invoice route state", () => {
  const page = read("app/app/documents/new/page.tsx");
  assert.match(page, /template === "crew-invoice"/);
  assert.match(page, /Create Crew Invoice/);
});

test("the library reads only this tenant's documents and only their own shares", () => {
  // Both halves matter. Scoping the document and then reading every share of
  // every tenant hands one workspace another workspace's client links.
  const index = read("app/app/library/page.tsx");
  assert.match(index, /withTenant\(/);
  assert.match(index, /where: \{ tenantId: page\.ctx\.tenantId, deletedAt: null \}/);

  const detail = read("app/app/library/[id]/page.tsx");
  assert.match(detail, /withTenant\(/);
  assert.match(detail, /where: \{ id, tenantId: page\.ctx\.tenantId, deletedAt: null \}/);
  assert.match(
    detail,
    /shares: \{ where: \{ tenantId: page\.ctx\.tenantId \}/,
    "an unscoped share include leaks other tenants' client links",
  );
});

test("the library can be added to and navigated out of", () => {
  const index = read("app/app/library/page.tsx");
  assert.match(
    index,
    /href="\/app\/library\/new"/,
    "a library with no add path can only be filled from a seed script",
  );
  const detail = read("app/app/library/[id]/page.tsx");
  assert.match(detail, /href="\/app\/library"/, "a detail page needs a way back");
  assert.match(detail, /lastEmailSentAt: share\.lastEmailSentAt/);
});

test("Library sends are reachable, tenant-branded, and receipted", () => {
  const manager = read("components/library/LibraryDocumentManager.tsx");
  assert.match(manager, /Email the link to the recipient now/);
  assert.match(manager, /sendEmail: alsoEmail/);
  assert.match(manager, /data\.delivery\?\.sent/);
  assert.doesNotMatch(manager, /External delivery is disabled/);

  const route = read("app/api/library/documents/[id]/share/route.ts");
  const rateLimitAt = route.indexOf("rateLimitGuard(RATE_LIMITS.emailSend)");
  const createAt = route.indexOf("companyDocumentShare.create");
  assert.ok(rateLimitAt > 0 && rateLimitAt < createAt);
  assert.match(route, /lastEmailSentAt: sentAt/);
  assert.match(route, /lastEmailProviderId: sendResult\.id/);
  assert.match(route, /lastEmailError: sendResult\.error/);
  assert.match(route, /resendSenderEmail/);
  assert.match(route, /withTenantRoute\(POSTInner\)/);
});

test("Documents keeps an error boundary and no route-level loading boundary", () => {
  const error = read("app/app/documents/error.tsx");
  assert.match(error, /export default function DocumentsError/);
  assert.match(error, /onClick=\{reset\}/);
  assert.match(error, /href="\/app\/production\/projects"/);
  assert.throws(
    () => read("app/app/documents/loading.tsx"),
    "a route-level loading.tsx flushes a 200 before the page body can fail",
  );
});

test("contact documents preserve GLM's W-9 history and delivery truth", () => {
  const page = read("app/app/people/[id]/documents/page.tsx");
  assert.match(page, /prisma\.w9Request\.findMany/);
  assert.match(page, /take: 20/);
  assert.match(page, /lastEmailError: true/);
  assert.match(page, /w9Requests\.map/);
  assert.match(page, /EMAIL_FAILED: "Email issue"/);
  assert.match(page, /Email was not delivered\. Retry or copy the link\./);
  assert.match(page, /file\?download=1/);

  const action = read("app/app/people/[id]/documents/W9RequestAction.tsx");
  const route = read("app/api/people/[id]/w9-request/route.ts");
  assert.doesNotMatch(action, /forceNew/);
  assert.doesNotMatch(route, /forceNew/);
});

test("the project document and file tabs keep their empty state, sharing, and upload honesty", () => {
  const documents = read(
    "app/app/production/projects/[id]/tabs/DocumentsTab.tsx",
  );
  assert.match(documents, /No documents linked to this project yet\./);
  assert.match(
    documents,
    /EmptyState/,
    "a bare line of grey text does not tell a first-time producer what a document is",
  );

  const files = read("app/app/production/projects/[id]/tabs/FilesTab.tsx");
  assert.match(
    files,
    /<FileShareControls/,
    "sharing a project file with someone who has no login is the point of the panel",
  );
  assert.match(
    files,
    /uploadedBy === "producer" \? "Team"/,
    "the badge answers who uploaded it, us or the client; naming the software answers nothing",
  );
  assert.match(
    files,
    /Transferred, not yet confirmed/,
    "an upload that reached storage without a row must not read as attached",
  );
  assert.match(
    files,
    /isProjectFile/,
    "the list endpoint is a trust boundary; a row from another project cannot render",
  );
});
