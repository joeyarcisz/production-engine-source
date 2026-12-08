import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Vercel Git builds run only for production", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    ignoreCommand?: string;
  };
  assert.equal(
    config.ignoreCommand,
    'if [ "$VERCEL_ENV" = "production" ]; then exit 1; else exit 0; fi',
  );
});
