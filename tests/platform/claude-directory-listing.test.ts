import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { CHATGPT_DIRECTORY_URL, CLAUDE_DIRECTORY_URL } from "@/lib/entity";
import { buildLlmsTxt } from "@/lib/llms-txt";

// Production Engine is a Community listing in Claude's connector directory.
// The places that tell someone how to connect Claude send them to that
// listing, and nothing claims more than a listing: the Anthropic Software
// Directory Terms forbid suggesting partnership, sponsorship or endorsement
// without Anthropic's written approval.

const SETUP_SURFACES = [
  "app/connect/page.tsx",
  "app/developers/quickstart/page.tsx",
  "components/system/ConnectClaudeCard.tsx",
];

test("the listing URL is the permanent directory address", () => {
  assert.equal(CLAUDE_DIRECTORY_URL, "https://claude.ai/directory/connectors/production-engine");
});

test("every Claude setup surface links the directory listing", () => {
  for (const file of SETUP_SURFACES) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /CLAUDE_DIRECTORY_URL/, `${file} does not link the directory listing`);
    assert.doesNotMatch(source, /Once Production Engine is listed/, `${file} still says the listing is coming`);
  }
});

// The same holds for the listing in ChatGPT's plugin directory: setup surfaces
// send people to it, and the words stay "listed in ChatGPT's plugin directory".
test("the ChatGPT listing URL is the plugin directory address", () => {
  assert.match(CHATGPT_DIRECTORY_URL, /^https:\/\/chatgpt\.com\/plugins\/plugin_[a-z0-9_]+$/);
});

test("every ChatGPT setup surface links the plugin directory listing", () => {
  for (const file of SETUP_SURFACES) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /CHATGPT_DIRECTORY_URL/, `${file} does not link the ChatGPT listing`);
  }
  const connect = readFileSync("app/connect/page.tsx", "utf8");
  assert.match(connect, /listed in ChatGPT&apos;s plugin directory/);
  assert.doesNotMatch(connect, /needs Developer mode/, "/connect still says ChatGPT needs Developer mode");
});

test("/connect states the connector's plan from the rule that gates it", () => {
  const connect = readFileSync("app/connect/page.tsx", "utf8");
  assert.match(connect, /minimumPlanTier\("connector"\)/);
  assert.doesNotMatch(connect, /active plan or free trial/);
  // One plan is sold and no visitor can start a trial (/signup without a plan
  // goes to /pricing), so the page names no tier ladder and promises no trial.
  assert.doesNotMatch(connect, /plan or above|free trial/);
  assert.match(connect, /faqJsonLd\(QUESTIONS\)/, "the FAQ markup must come from the questions the page shows");
});

test("/llms.txt does not name the directory listing", () => {
  assert.ok(!buildLlmsTxt().includes(CLAUDE_DIRECTORY_URL));
});

const CLAIM =
  /\b(official|verified|certified|endorsed|partnered|partner)\b[^.\n]{0,40}\b(Claude|Anthropic|ChatGPT|OpenAI)\b|\b(Claude|Anthropic|ChatGPT|OpenAI)\b[^.\n]{0,40}\b(official|verified|certified|endorsed|partnered|partner)\b/i;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("no shipped copy claims an Anthropic or OpenAI partnership, endorsement or verification", () => {
  const offenders: string[] = [];
  for (const file of ["app", "components", "lib"].flatMap(sourceFiles)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        const code = line.trim();
        if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
        if (CLAIM.test(code)) offenders.push(`${file}:${index + 1}: ${code}`);
      });
  }
  assert.deepEqual(offenders, []);
});
