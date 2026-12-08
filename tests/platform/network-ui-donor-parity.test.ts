import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("Network keeps the donor directory surface", () => {
  const page = read("app/app/network/page.tsx");
  const client = read("app/app/network/NetworkPageClient.tsx");
  const crossLinks = read("components/admin/DirectoryCrossLinks.tsx");

  assert.match(client, /<DirectoryCrossLinks current="network"/);
  assert.match(client, /External partners Production Engine can pull in/);
  assert.match(client, /border-card-border bg-black\/20/);
  // Two situations, two answers: a search that found nothing is not a
  // workspace with no partners in it.
  assert.match(client, /No resources match that search\./);
  assert.match(client, /The network is empty\./);
  assert.match(client, /Day rate/);
  assert.match(page, /dayRateCents/);
  for (const href of [
    "/app/people",
    "/app/crew",
    "/app/production/cast",
    "/app/network",
  ]) {
    assert.match(crossLinks, new RegExp(href.replaceAll("/", "\\/")));
  }
});
