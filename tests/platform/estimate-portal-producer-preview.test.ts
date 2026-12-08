/**
 * Live 2026-09-23: Open Portal showed the producer a live Approve button, one
 * click from accepting their own estimate and creating a project. And Draft in
 * Email / Copy Portal Link handed a client the link while the row still said
 * DRAFT. Clients keep approving any live link (#498); a signed-in member of the
 * workspace now previews with the buttons off, and handing out the link marks
 * a draft Sent.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(f, "utf8");

test("a workspace member opening the portal gets a preview, not live buttons", () => {
  const page = read("app/estimate/[token]/page.tsx");
  assert.match(page, /tenantContextFromSession\(await getSession\(\)\)/);
  assert.match(page, /isProducerPreview = viewerContext\?\.tenantId === resolved\.tenantId;/);
  assert.match(page, /preview=\{isProducerPreview\}/);

  const client = read("app/estimate/[token]/EstimatePortalClient.tsx");
  assert.equal((client.match(/disabled=\{preview\}/g) ?? []).length, 2);
  assert.match(client, /Preview: this is what your client sees/);
});

test("the client approve path still accepts a draft link", () => {
  assert.match(
    read("lib/estimate-response.ts"),
    /CLIENT_RESPONDABLE_STATUSES = new Set<string>\(\["DRAFT", \.\.\.OPEN_OFFER_STATUSES\]\)/,
  );
});

test("handing the link out marks a draft Sent, Open Portal does not", () => {
  const src = read("app/app/estimates/EstimateBuilder.tsx");
  const draft = src.slice(src.indexOf("async function handleDraftInEmail()"));
  assert.match(draft.slice(0, 2000), /await markSentIfDraft\(targetId\)/);
  const copy = src.slice(src.indexOf("function handleCopyPortalLink()"));
  assert.match(copy.slice(0, 2500), /await markSentIfDraft\(r\.targetId\)/);
  const portal = src.slice(
    src.indexOf("async function handleOpenPortal()"),
    src.indexOf("async function handleOpenPortal()") + 1200,
  );
  assert.doesNotMatch(portal, /markSentIfDraft/);
  assert.match(src, /version: baseVersionRef\.current/);
});
