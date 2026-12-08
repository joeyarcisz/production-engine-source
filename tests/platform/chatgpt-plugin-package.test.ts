import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { CHATGPT_TOOL_NAMES } from "../../lib/mcp/chatgpt";

test("listing validation rejects missing support, oversized copy and a stale tool count", async () => {
  const { validatePackageManifest } = await import("../../scripts/package-chatgpt-plugin.mjs");
  const root = "plugins/production-engine-chatgpt";
  const manifest = JSON.parse(await readFile(path.join(root, "plugin.json"), "utf8"));
  const readme = await readFile(path.join(root, "README.md"), "utf8");
  const icon = await readFile(path.join(root, "assets/icon.png"));
  assert.doesNotThrow(() => validatePackageManifest(manifest, readme, icon));

  const missingSupport = structuredClone(manifest);
  delete missingSupport.extensions["com.openai"].interface.supportURL;
  assert.throws(() => validatePackageManifest(missingSupport, readme, icon), /supportURL/);
  const longDescription = structuredClone(manifest);
  longDescription.extensions["com.openai"].interface.shortDescription = "x".repeat(31);
  assert.throws(() => validatePackageManifest(longDescription, readme, icon), /shortDescription/);
  const staleReadme = readme.replace(`${CHATGPT_TOOL_NAMES.size} read-only MCP tools`, "11 read-only MCP tools");
  assert.notEqual(staleReadme, readme, "The regression must change the real tool count");
  assert.throws(() => validatePackageManifest(manifest, staleReadme, icon), /README tool count/);

  const brandedPrompt = structuredClone(manifest);
  brandedPrompt.extensions["com.openai"].interface.defaultPrompt[0] = "Show my Production Engine projects.";
  assert.throws(() => validatePackageManifest(brandedPrompt, readme, icon), /must not mention the app name/);
  const unknownTool = structuredClone(manifest);
  unknownTool.extensions["com.openai"].review.test_cases.positive[0].tools_triggered = "start_estimate";
  assert.throws(() => validatePackageManifest(unknownTool, readme, icon), /Unknown review tool/);
  const emptyCase = structuredClone(manifest);
  emptyCase.extensions["com.openai"].review.test_cases.negative[0].expected_behavior = " ";
  assert.throws(() => validatePackageManifest(emptyCase, readme, icon), /needs expected_behavior/);
  const unsafeAsset = structuredClone(manifest);
  unsafeAsset.extensions["com.openai"].interface.logo = "../../.env";
  assert.throws(() => validatePackageManifest(unsafeAsset, readme, icon), /packaged PNG asset/);
  const rectangularIcon = Buffer.from(icon);
  rectangularIcon.writeUInt32BE(icon.readUInt32BE(16) + 1, 20);
  assert.throws(() => validatePackageManifest(manifest, readme, rectangularIcon), /must be square/);
});

test("the ChatGPT ZIP contains the portable manifest, server, skill and declared assets only", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "pe-chatgpt-package-"));
  try {
    const output = path.join(directory, "plugin.zip");
    execFileSync(process.execPath, ["--import", "tsx", "scripts/package-chatgpt-plugin.mjs", output], { stdio: "pipe" });
    const zip = await JSZip.loadAsync(await readFile(output));
    assert.deepEqual(Object.values(zip.files).filter((entry) => !entry.dir).map((entry) => entry.name).sort(), ["README.md", "assets/icon.png", "mcp.json", "plugin.json", "skills/production-workspace/SKILL.md"]);
    const manifest = JSON.parse(await zip.file("plugin.json")!.async("string"));
    assert.equal(manifest.version, "0.1.2");
    const mcp = JSON.parse(await zip.file("mcp.json")!.async("string"));
    assert.equal(mcp.mcpServers["production-engine"].url, "https://production-engine.com/api/mcp/openai");
    assert.equal(manifest.extensions["com.openai"].review.test_cases.positive.length, 5);
    assert.equal(manifest.extensions["com.openai"].review.test_cases.negative.length, 3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
