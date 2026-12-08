/**
 * Every place a workspace can make the platform store a file must reserve
 * that file's size against the workspace's storage cap first
 * (lib/billing/usage-caps.ts). A write that skips the reservation is storage
 * a Free workspace gets for nothing, so this reads the source: in every
 * tracked file under app/ and lib/, the blob writes may not outnumber the
 * reservations. A new upload route or server-side write fails here until it
 * reserves, or until it is listed below as store plumbing whose every caller
 * already reserves.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Store plumbing: each defines a write that its callers reserve for. */
const PLUMBING: Readonly<Record<string, string>> = {
  "lib/treatment-blob-store.ts": "the store wrapper; callers reserve before put",
  "lib/intake/blob-store.ts":
    "the intake store and putIntakeBlobAndPersist; each putIntakeBlobAndPersist call site is counted as a write below",
};

const WRITE_PATTERNS: readonly RegExp[] = [
  // Client upload tokens.
  /\bhandleUpload(?:Presigned)?\(/g,
  // Server-side writes through a blob store or the raw Blob API.
  /BlobStore\(\)\)?\.put\(/g,
  /\bstore\.put\(/g,
  /\bapi\.put\(/g,
  // The intake store's write-then-persist helper; its callers reserve.
  /\bputIntakeBlobAndPersist\(/g,
];
const RAW_PUT_IMPORT = /import\s*\{[^}]*\bput\b[^}]*\}\s*from\s*"@vercel\/blob"/;
const RESERVE_PATTERN = /\b(?:reserveUploadBytes|reserveStoredBytes)\(/g;

function count(source: string, pattern: RegExp): number {
  return source.match(pattern)?.length ?? 0;
}

function writeCount(source: string): number {
  let writes = WRITE_PATTERNS.reduce((sum, pattern) => sum + count(source, pattern), 0);
  // A file that imports the raw Blob `put` writes once per bare put( call.
  if (RAW_PUT_IMPORT.test(source)) writes += count(source, /(?<![.\w])put\(/g);
  return writes;
}

const tracked = execFileSync("git", ["ls-files", "app", "lib"], { encoding: "utf8" })
  .split("\n")
  .filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path));

test("every blob write a workspace can cause reserves storage first", () => {
  const writers: string[] = [];
  for (const path of tracked) {
    const source = readFileSync(path, "utf8");
    const writes = writeCount(source);
    if (writes === 0) continue;
    writers.push(path);
    if (path in PLUMBING) continue;
    const reserves = count(source, RESERVE_PATTERN);
    assert.ok(
      reserves >= writes,
      `${path} writes blobs ${writes} time(s) but reserves storage ${reserves} time(s). ` +
        "Call reserveStoredBytes or reserveUploadBytes (lib/billing/usage-caps.ts) before each write, " +
        "or upload through handlePrivateUpload.",
    );
  }
  // The scan has to find the writes it exists to police, or it proves nothing.
  for (const known of [
    "lib/private-blob-upload.ts",
    "app/api/traffic/uploads/route.ts",
    "lib/intake-document-route-handlers.ts",
    "app/api/production/projects/[id]/treatment/[treatmentId]/image/route.ts",
    "app/api/w9/[token]/upload/route.ts",
    "lib/workspace-logo-store.ts",
    "lib/treatment-assets.ts",
    "lib/intake/persistence.ts",
    "app/api/scope-engine/intake-documents/extract/route.ts",
  ]) {
    assert.ok(writers.includes(known), `the scan no longer sees the blob write in ${known}`);
  }
});

test("store plumbing entries still exist and still write", () => {
  for (const path of Object.keys(PLUMBING)) {
    assert.ok(tracked.includes(path), `${path} is listed as plumbing but is gone`);
    assert.ok(writeCount(readFileSync(path, "utf8")) > 0, `${path} no longer writes; drop it from PLUMBING`);
  }
});

/**
 * The other half: a delete gives back what the upload reserved
 * (lib/billing/storage-release.ts). A delete that skips the release leaves the
 * workspace's count high, so a paying producer who replaces cuts runs out of
 * room they paid for. Every tracked file that deletes stored files must
 * release at least as often as it deletes, or be listed below.
 */
const DELETE_PLUMBING: Readonly<Record<string, string>> = {
  "lib/private-blob-ownership.ts": "deleteOwnedUpload itself; each caller releases after it",
  "lib/treatment-blob-store.ts": "the store wrapper's del; callers release",
  "lib/intake/blob-store.ts":
    "the intake store's del, and putIntakeBlobAndPersist's cleanup when the save fails, which keeps the reservation its caller made (the count reads high)",
};
/** Deletes that keep their reservation on purpose, so the count reads high, never low. */
const KEEPS_RESERVATION: Readonly<Record<string, string>> = {
  "lib/intake-document-route-handlers.ts":
    "an intake upload rejected on completion; it was reserved without a pathname (random suffix), so there is no ledger row to release",
};

const DELETE_PATTERNS: readonly RegExp[] = [/\bdeleteOwnedUpload\(/g, /\.del\(/g];
const RAW_DEL_IMPORT = /import\s*\{[^}]*\bdel\b[^}]*\}\s*from\s*"@vercel\/blob"/;
const RELEASE_PATTERN = /\b(?:releaseUploadStorage|releaseStoredBytes)\(/g;

function deleteCount(source: string): number {
  let deletes = DELETE_PATTERNS.reduce((sum, pattern) => sum + count(source, pattern), 0);
  // A file that imports the raw Blob `del` deletes once per bare del( call.
  if (RAW_DEL_IMPORT.test(source)) deletes += count(source, /(?<![.\w])del\(/g);
  return deletes;
}

test("every blob delete a workspace can cause gives its storage back", () => {
  const deleters: string[] = [];
  for (const path of tracked) {
    const source = readFileSync(path, "utf8");
    const deletes = deleteCount(source);
    if (deletes === 0) continue;
    deleters.push(path);
    if (path in DELETE_PLUMBING || path in KEEPS_RESERVATION) continue;
    const releases = count(source, RELEASE_PATTERN);
    assert.ok(
      releases >= deletes,
      `${path} deletes stored files ${deletes} time(s) but gives storage back ${releases} time(s). ` +
        "Call releaseUploadStorage (or releaseStoredBytes for a server write) from lib/billing/storage-release.ts " +
        "after each delete succeeds, or list the file in KEEPS_RESERVATION with the reason.",
    );
  }
  // The scan has to find the deletes it exists to police, or it proves nothing.
  for (const known of [
    "app/api/production/projects/[id]/files/[fileId]/route.ts",
    "app/api/portal/projects/[projectId]/files/[fileId]/route.ts",
    "app/api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/route.ts",
    "app/api/admin/portal/[projectId]/assets/[assetId]/route.ts",
    "app/api/portal/projects/[projectId]/assets/[assetId]/route.ts",
    "app/api/admin/portal/[projectId]/deliverables/[deliverableId]/files/route.ts",
    "app/api/w9/[token]/upload/route.ts",
  ]) {
    assert.ok(deleters.includes(known), `the scan no longer sees the blob delete in ${known}`);
  }
  for (const path of [...Object.keys(DELETE_PLUMBING), ...Object.keys(KEEPS_RESERVATION)]) {
    assert.ok(deleters.includes(path), `${path} is listed but no longer deletes; drop it from the list`);
  }
});

/**
 * Every workspace shares one private store, and a stored file's pathname
 * carries no workspace id. So a route deleting a stored file by the URL on its
 * row could delete another workspace's file, if that URL was copied in from
 * there. deleteOwnedUpload (lib/private-blob-ownership.ts) deletes only what
 * this workspace reserved. Routes go through it; the raw delete is for the
 * store wrappers above and the server writes listed here.
 */
const ROUTE_SERVER_DELETES: Readonly<Record<string, string>> = {
  "app/api/w9/[token]/upload/route.ts":
    "cleans up the W-9 file it wrote itself a moment earlier, under a key it made, when saving the row fails",
};

function rawDeleteCount(source: string): number {
  let deletes = count(source, /\.del\(/g);
  if (RAW_DEL_IMPORT.test(source)) deletes += count(source, /(?<![.\w])del\(/g);
  return deletes;
}

test("a route deletes stored files only through deleteOwnedUpload", () => {
  const rawRoutes: string[] = [];
  for (const path of tracked.filter((p) => p.startsWith("app/"))) {
    const source = readFileSync(path, "utf8");
    if (rawDeleteCount(source) === 0) continue;
    rawRoutes.push(path);
    assert.ok(
      path in ROUTE_SERVER_DELETES,
      `${path} deletes from the Blob store directly. Delete through deleteOwnedUpload ` +
        "(lib/private-blob-ownership.ts) so only this workspace's own files can be deleted, " +
        "or list a server-written delete in ROUTE_SERVER_DELETES with the reason.",
    );
  }
  for (const path of Object.keys(ROUTE_SERVER_DELETES)) {
    assert.ok(rawRoutes.includes(path), `${path} is listed but no longer deletes directly; drop it`);
  }
});
