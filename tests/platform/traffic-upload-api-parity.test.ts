import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const ROUTE = "app/api/traffic/uploads/route.ts";

test("GLM Traffic private-upload tokens retain the source media policy and tenant-admin seam", () => {
  assert.ok(existsSync(ROUTE), `${ROUTE} must exist`);
  const source = readFileSync(ROUTE, "utf8");

  assert.match(source, /handleUpload\(/);
  assert.match(source, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(source, /export const POST = withTenantRoute\(POSTInner\)/);
  assert.match(source, /\.\.\.ALLOWED_FILE_TYPES/);
  for (const contentType of [
    "application/x-subrip",
    "text/vtt",
    "text/plain",
    "audio/mpeg",
    "audio/wav",
    "audio/x-wav",
    "audio/aac",
  ]) {
    assert.match(source, new RegExp(`"${contentType}"`));
  }
  assert.match(source, /addRandomSuffix: true/);
  // The size limit is still MAX_FILE_SIZE; a capped workspace is signed for
  // the smaller of that and the size it reserved (lib/billing/usage-caps.ts).
  assert.match(source, /routeGrantBytes: MAX_FILE_SIZE/);
  assert.match(source, /maximumSizeInBytes,/);
  assert.match(source, /error: "Unauthorized"/);
  assert.match(source, /error: "The upload did not go through\. Please try again\."/);
  assert.match(source, /logError\(\{ route: "POST \/api\/traffic\/uploads" \}, err\)/);
  assert.doesNotMatch(source, /prisma\./);
});

test("the section policy keeps GLM's Traffic upload token admin-only", () => {
  const policy = readFileSync("lib/section-permissions.ts", "utf8");
  assert.match(policy, /prefix: "\/api\/traffic\/uploads"/);
  assert.match(policy, /methods: \["POST"\]/);
});
