import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  clearProposalFileDirective,
  collectProposalAssetReferences,
  findProposalSourceFile,
  normalizeProposalAssetPath,
  readProposalFileDirective,
  rewriteProposalAssetReferences,
  setProposalAssetDirective,
  setProposalSourceDirective,
} from "../../lib/project-proposal-artifacts";

const file = (id: string, fileName: string, fileType: string, notes: string | null, uploadedBy = "producer") => ({ id, fileName, fileType, notes, uploadedBy, blobUrl: `https://blob.invalid/${id}` });

test("proposal note directives preserve human notes and choose one HTML source", () => {
  const sourceNotes = setProposalSourceDirective("Client-ready draft");
  assert.equal(sourceNotes, "Client-ready draft\nproposal:source");
  assert.deepEqual(readProposalFileDirective(sourceNotes), { kind: "source" });
  assert.equal(clearProposalFileDirective(sourceNotes), "Client-ready draft");
  assert.equal(findProposalSourceFile([file("one", "pitch.html", "text/html", sourceNotes), file("two", "image.png", "image/png", null)])?.id, "one");
});

test("proposal asset paths reject absolute, remote, and traversal paths", () => {
  assert.equal(normalizeProposalAssetPath("assets/hero image.jpg"), "assets/hero image.jpg");
  for (const unsafe of ["/etc/passwd", "../secret", "assets/../../secret", "https://example.com/a.png", "//example.com/a.png", "#anchor"]) assert.equal(normalizeProposalAssetPath(unsafe), null);
  assert.equal(setProposalAssetDirective("Creative still", "assets/hero.jpg"), "Creative still\nproposal:asset assets/hero.jpg");
});

test("proposal asset collection is deterministic and de-duplicates paths", () => {
  const assets = collectProposalAssetReferences([file("a", "a.png", "image/png", "proposal:asset assets/a.png"), file("b", "b.png", "image/png", "proposal:asset assets/a.png"), file("c", "c.css", "text/css", "proposal:asset styles/main.css")]);
  assert.deepEqual(assets.map(({ file: item, path }) => [item.id, path]), [["a", "assets/a.png"], ["c", "styles/main.css"]]);
});

test("proposal renderer rewrites mapped HTML and CSS references but leaves external URLs alone", () => {
  const html = '<img src="assets/a.png?x=1" srcset="assets/a.png 1x, assets/a@2x.png 2x"><a href="https://example.com">x</a><style>.hero{background:url(\'assets/a.png\')}</style>';
  const rendered = rewriteProposalAssetReferences(html, [{ path: "assets/a.png", href: "/api/files/a/content" }, { path: "assets/a@2x.png", href: "/api/files/a2/content" }]);
  assert.match(rendered, /src="\/api\/files\/a\/content\?x=1"/);
  assert.match(rendered, /srcset="\/api\/files\/a\/content 1x, \/api\/files\/a2\/content 2x"/);
  assert.match(rendered, /url\('\/api\/files\/a\/content'\)/);
  assert.match(rendered, /href="https:\/\/example.com"/);
});

test("proposal routes retain tenant wrapping and authenticated private-blob proxy paths", async () => {
  const patchRoute = await readFile(new URL("../../app/api/production/projects/[id]/files/[fileId]/route.ts", import.meta.url), "utf8");
  const proposalRoute = await readFile(new URL("../../app/app/production/projects/[id]/proposal/route.ts", import.meta.url), "utf8");
  const filesTab = await readFile(new URL("../../app/app/production/projects/[id]/tabs/FilesTab.tsx", import.meta.url), "utf8");
  assert.match(patchRoute, /export const PATCH = withTenantRoute\(PATCH_inner\)/);
  assert.match(patchRoute, /where: \{ id: fileId, projectId: id \}/);
  const proposalServe = await readFile(new URL("../../lib/project-proposal-serve.ts", import.meta.url), "utf8");
  assert.match(proposalRoute, /readProposalBlob\(sourceFile\.blobUrl, request\.url\)/);
  assert.match(proposalServe, /get\(blobUrl, \{ access: "private", \.\.\.\(await privateBlobAuth\(\)\) \}\)/);
  assert.match(proposalRoute, /export const GET = withTenantRoute\(GET_inner\)/);
  assert.match(proposalRoute, /\/files\/\$\{file\.id\}\/content/);
  assert.doesNotMatch(proposalRoute, /\/admin\/production/);
  assert.match(filesTab, /href=\{`\/app\/production\/projects\/\$\{projectId\}\/proposal`\}/);
});

test("a portal client's upload is never the proposal page", () => {
  // Marked as the source, named like the proposal, or both: a client file is
  // skipped, so "Open Proposal" can only serve what the team uploaded.
  const clientMarked = file("c1", "proposal.html", "text/html", "proposal:source", "client");
  const clientNamed = file("c2", "proposal.html", "text/html", null, "client");
  assert.equal(findProposalSourceFile([clientMarked]), null);
  assert.equal(findProposalSourceFile([clientNamed]), null);
  const team = file("t1", "pitch.html", "text/html", "proposal:source");
  assert.equal(findProposalSourceFile([clientMarked, team])?.id, "t1");


  // A client's image a producer mapped as an asset still resolves: it loads as
  // an image, never as the page.
  const mappedClientAsset = file("c3", "hero.jpg", "image/jpeg", "proposal:asset assets/hero.jpg", "client");
  assert.deepEqual(collectProposalAssetReferences([mappedClientAsset]).map((ref) => ref.file.id), ["c3"]);
});
