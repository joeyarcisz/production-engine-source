import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  generateProjectFileShareToken,
  isProjectFileShareToken,
  projectFileShareExpiry,
  projectFileSharePath,
  projectFileShareState,
} from "@/lib/project-file-share";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

/**
 * Sending a client a rough cut, a location scout, or a signed release was
 * something the product could not do. The producer's only option was the
 * in-app proxy, which requires a login the client does not have.
 *
 * The reason was a CLONE-NOTE on that proxy: "the twin has no sanctioned
 * tenant-resolution crossing for ProjectFile", and "the no-login share link
 * restores when a public-token seam for project files lands." The note was
 * accurate when written and describes work nobody went back to do. That is the
 * failure mode: an absent feature gets found, a documented reason for its
 * absence reads as settled.
 *
 * The donor's own answer is worse than no answer. There the file's cuid IS the
 * capability: it appears in admin URLs, it cannot expire, and it cannot be
 * revoked. This copies CompanyDocumentShare instead, which PE already had.
 */

const API = "app/api/production/projects/[id]/files/[fileId]/share/route.ts";
const PUBLIC = "app/f/[token]/route.ts";
const PROXY =
  "app/api/production/projects/[id]/files/[fileId]/content/route.ts";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("a token carries 256 bits and is shape-checked before any query", () => {
  const token = generateProjectFileShareToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(isProjectFileShareToken(token), true);
  assert.equal(projectFileSharePath(token), `/f/${token}`);
  // A cuid is what the donor uses. It must not resolve here.
  assert.equal(isProjectFileShareToken("clx8k2p9a0000abcdefghijkl"), false);
  assert.equal(isProjectFileShareToken(""), false);
  assert.equal(isProjectFileShareToken("../../etc/passwd"), false);
  // 43 chars, but the trailing sextet carries bits a 256-bit payload cannot.
  assert.equal(isProjectFileShareToken(`${"A".repeat(42)}B`), false);
  assert.equal(isProjectFileShareToken("A".repeat(42)), false);
  assert.equal(isProjectFileShareToken("A".repeat(44)), false);
  for (let i = 0; i < 200; i += 1) {
    assert.equal(
      isProjectFileShareToken(generateProjectFileShareToken()),
      true,
    );
  }
});

test("expiry and revocation both close a link, and say so the same way", () => {
  const now = new Date("2026-08-13T12:00:00.000Z");
  assert.equal(
    projectFileShareExpiry("7d", now)?.toISOString(),
    "2026-08-20T12:00:00.000Z",
  );
  assert.equal(projectFileShareExpiry("never", now), null);
  assert.equal(
    projectFileShareState({ revokedAt: null, expiresAt: null }, now),
    "open",
  );
  // Expiring exactly now is closed, not open for one more millisecond.
  assert.equal(
    projectFileShareState({ revokedAt: null, expiresAt: now }, now),
    "closed",
  );
  assert.equal(
    projectFileShareState({ revokedAt: now, expiresAt: null }, now),
    "closed",
  );
});

test("the public route resolves the tenant through the one sanctioned crossing", () => {
  const source = code(PUBLIC);
  assert.match(source, /resolveProjectFileShareToken\(token\)/);
  // Everything after resolution is read back inside the workspace, the same
  // shape as /library/[token]. A findFirst outside withTenant would be the
  // crossing the CLONE-NOTE was right to refuse.
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  const enters = source.indexOf("withTenant(");
  assert.ok(source.indexOf("prisma.projectFileShare.findFirst") > enters);
  assert.ok(source.indexOf("prisma.tenantConfig.findFirst") > enters);
  // The blob is private and streamed. A redirect would hand the reader a
  // storage URL that outlives the revoke.
  assert.match(source, /streamPrivateBlob\(/);
  assert.doesNotMatch(source, /redirect\(/);
  assert.doesNotMatch(
    source,
    /blobUrl \}/,
    "the blob URL never leaves the server",
  );
});

test("the view counter cannot lose a count or credit a closed link", () => {
  const source = code(PUBLIC);
  // Read-modify-write drops concurrent opens; a plain update ignores a revoke
  // that landed between the lifecycle read and here.
  assert.match(source, /updateMany\(\{/);
  assert.match(source, /viewCount: \{ increment: 1 \}/);
  assert.match(source, /revokedAt: null/);
  assert.match(source, /expiresAt: \{ gt: now \}/);
  assert.match(source, /tracked\.count !== 1/);
});

test("a closed link says nothing about which way it closed", () => {
  const source = readFileSync(PUBLIC, "utf8");
  const expired = source.split("expired or been revoked").length - 1;
  assert.equal(expired, 2, "both closed paths use the same words");
  assert.doesNotMatch(source, /has been revoked\./);
  // 410 for closed, 404 for never-existed. A closed link is not a lie about
  // whether the file was ever there; a bad token gets no signal either way.
  assert.match(source, /410,?\s*\)/);
  assert.match(source, /404,?\s*\)/);
  assert.match(source, /noindex, nofollow/);
});

test("the crawler is told about /f/ the way it is told about /library/", () => {
  const robots = readFileSync("app/robots.ts", "utf8");
  assert.match(
    robots,
    /"\/f\/"/,
    "a token-gated file link must not be indexed",
  );
});

test("the token is exempt from tenant-scoped uniqueness on purpose", () => {
  const gate = readFileSync("scripts/check-tenancy.mjs", "utf8");
  assert.match(gate, /"ProjectFileShare\.token"/);
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const at = schema.indexOf("model ProjectFileShare");
  assert.ok(at > 0, "the model exists");
  const model = schema.slice(at, at + 1200);
  assert.match(model, /token\s+String\s+@unique/);
  assert.match(model, /@@index\(\[tenantId, projectFileId\]\)/);
  // The file owns its links. Deleting the file must not leave a live token
  // pointing at a blob nobody can see in the app any more.
  assert.match(schema.slice(at, at + 1200), /onDelete: Cascade/);
  const sql = readFileSync(
    "prisma/migrations/20260826000000_project_file_share/migration.sql",
    "utf8",
  );
  assert.match(sql, /CREATE UNIQUE INDEX "ProjectFileShare_token_key"/);
  assert.match(sql, /ON DELETE CASCADE/);
});

test("the API scopes every write to the file in the URL", () => {
  const source = code(API);
  assert.match(source, /withTenantRoute\(GETInner\)/);
  assert.match(source, /withTenantRoute\(POSTInner\)/);
  assert.match(source, /withTenantRoute\(DELETEInner\)/);
  // findFile is the guard: a fileId from another project, or another
  // workspace, is a 404 before anything is minted or revoked.
  assert.equal(
    source.split("findFile(").length - 1,
    4,
    "declared once, used by all three",
  );
  // Revoke is scoped to the file as well as the share id, so a share id
  // belonging to a different file cannot be closed through this URL.
  assert.match(
    source,
    /updateMany\(\{\s*where: \{ id: shareId, projectFileId: file\.id, revokedAt: null \}/,
  );
  // Already-revoked links keep their original timestamp: when the door closed
  // is the fact worth having.
  assert.match(source, /revoked\.count === 0/);
});

test("the proxy note no longer promises work that has landed", () => {
  const source = readFileSync(PROXY, "utf8");
  assert.doesNotMatch(source, /CLONE-NOTE/);
  assert.doesNotMatch(
    source,
    /no sanctioned tenant-resolution crossing/,
    "the crossing exists now; leaving the claim is how this defect happened",
  );
  const ledger = readFileSync(
    "docs/build-package-v2/CLONE-NOTE-CLOSEOUT-LEDGER.md",
    "utf8",
  );
  // No table ROW for the proxy. The withdrawal is recorded in prose on the row
  // that replaced it, which is the point: the reason has to survive, the claim
  // must not.
  assert.doesNotMatch(
    ledger,
    /^\| `app\/api\/production\/projects\/\[id\]\/files\/\[fileId\]\/content\/route\.ts` \|/m,
  );
  assert.match(
    ledger,
    /^\| `lib\/project-file-share\.ts` \| INTENTIONAL_SEAM \|/m,
  );
});

test("the producer can reach the API from the file list", () => {
  // The whole defect class here is a built surface with no way in. An API
  // nothing calls is the same bug wearing a different hat.
  const tab = readFileSync(
    "app/app/production/projects/[id]/tabs/FilesTab.tsx",
    "utf8",
  );
  assert.match(tab, /<FileShareControls/);
  const controls = readFileSync(
    "app/app/production/projects/[id]/tabs/FileShareControls.tsx",
    "utf8",
  );
  assert.match(controls, /method: "POST"/);
  assert.match(controls, /method: "DELETE"/);
  assert.match(controls, /Revoke/);
  // A paying user is told what the link is before they hand it to a client.
  assert.match(controls, /no password/i);
});

test("shares round-trip, close, and stay inside their workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { resolveProjectFileShareToken } =
      await import("../../lib/public-tokens");

    const makeWorkspace = async (slug: string) => {
      const tenant = await prisma.tenant.create({
        data: { slug, name: slug },
      });
      return withTenant({ tenantId: tenant.id }, async () => {
        const client = await prisma.client.create({
          data: { tenantId: tenant.id, name: "Acme" },
        });
        const project = await prisma.project.create({
          data: { tenantId: tenant.id, name: "Spot", clientId: client.id },
        });
        const file = await prisma.projectFile.create({
          data: {
            tenantId: tenant.id,
            projectId: project.id,
            category: "OTHER",
            fileName: "rough-cut.mp4",
            fileSize: 12,
            fileType: "video/mp4",
            blobUrl: `https://blob.test/${slug}.mp4`,
            uploadedBy: "producer",
            uploadedByName: "Joey",
          },
        });
        return { tenantId: tenant.id, file };
      });
    };

    const a = await makeWorkspace("share-a");
    const b = await makeWorkspace("share-b");
    const asA = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: a.tenantId }, fn);
    const asB = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: b.tenantId }, fn);

    const token = generateProjectFileShareToken();
    await asA(() =>
      prisma.projectFileShare.create({
        data: {
          tenantId: a.tenantId,
          projectFileId: a.file.id,
          token,
          recipientName: "Agency producer",
          expiresAt: projectFileShareExpiry("30d"),
        },
      }),
    );

    // Resolution happens with no tenant scope at all: that is the point of the
    // crossing, and it must return coordinates only.
    const resolved = await resolveProjectFileShareToken(token);
    assert.deepEqual(Object.keys(resolved ?? {}).sort(), [
      "projectFileId",
      "shareId",
      "tenantId",
    ]);
    assert.equal(resolved?.tenantId, a.tenantId);
    assert.equal(resolved?.projectFileId, a.file.id);

    // A cuid is refused before it reaches the database, so the donor's link
    // shape is not quietly honoured here.
    assert.equal(await resolveProjectFileShareToken(a.file.id), null);
    assert.equal(
      await resolveProjectFileShareToken(generateProjectFileShareToken()),
      null,
    );

    // The neighbouring workspace cannot see or revoke it, even holding the id.
    const seenByB = await asB(() =>
      prisma.projectFileShare.findFirst({ where: { id: resolved!.shareId } }),
    );
    assert.equal(seenByB, null);
    const revokedByB = await asB(() =>
      prisma.projectFileShare.updateMany({
        where: { id: resolved!.shareId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    );
    assert.equal(
      revokedByB.count,
      0,
      "a neighbour cannot close someone else's link",
    );

    // Two opens race. Both must count.
    const now = new Date();
    const open = () =>
      asA(() =>
        prisma.projectFileShare.updateMany({
          where: {
            id: resolved!.shareId,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          data: { viewCount: { increment: 1 }, lastViewedAt: now },
        }),
      );
    await open();
    await open();
    const counted = await asA(() =>
      prisma.projectFileShare.findFirst({ where: { id: resolved!.shareId } }),
    );
    assert.equal(counted?.viewCount, 2);

    // Revoke, then try to open again.
    const closed = await asA(() =>
      prisma.projectFileShare.updateMany({
        where: { id: resolved!.shareId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    );
    assert.equal(closed.count, 1);
    const afterRevoke = await open();
    assert.equal(afterRevoke.count, 0, "a revoked link stops counting opens");
    const finalRow = await asA(() =>
      prisma.projectFileShare.findFirst({ where: { id: resolved!.shareId } }),
    );
    assert.equal(finalRow?.viewCount, 2, "and stops serving the file");
    assert.equal(projectFileShareState(finalRow!), "closed");

    // The token still resolves; the lifecycle check is what closes the door,
    // and it lives inside the tenant scope where the rest of the row is.
    assert.notEqual(await resolveProjectFileShareToken(token), null);

    // An expired link closes without anyone revoking it.
    const staleToken = generateProjectFileShareToken();
    await asA(() =>
      prisma.projectFileShare.create({
        data: {
          tenantId: a.tenantId,
          projectFileId: a.file.id,
          token: staleToken,
          expiresAt: new Date(Date.now() - 1000),
        },
      }),
    );
    const stale = await resolveProjectFileShareToken(staleToken);
    const staleOpen = await asA(() =>
      prisma.projectFileShare.updateMany({
        where: {
          id: stale!.shareId,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        data: { viewCount: { increment: 1 } },
      }),
    );
    assert.equal(staleOpen.count, 0);

    // Deleting the file takes its links with it: a live token must not outlive
    // the thing it points at.
    await asA(() =>
      prisma.projectFile.deleteMany({ where: { id: a.file.id } }),
    );
    assert.equal(await resolveProjectFileShareToken(token), null);
    assert.equal(await resolveProjectFileShareToken(staleToken), null);
  } finally {
    // The socket server holds the event loop open; without this the file never
    // exits and the suite looks hung rather than failed.
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // failure-honesty: silent because the client never came up. There is
      // nothing to disconnect, and the assertion that already failed is the
      // report; a teardown error on top of it would bury the real one.
    }
    await db.stop();
  }
});
