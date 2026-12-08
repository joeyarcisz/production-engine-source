import assert from "node:assert/strict";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { CHATGPT_TOOL_NAMES } from "../lib/mcp/chatgpt.ts";

/** Listing limits: https://developers.openai.com/plugins/deploy/submission-errors */
export function validatePackageManifest(manifest, readme, icon) {
  assert.equal(manifest.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.equal(manifest.name, "production-engine");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  const extension = manifest.extensions?.["com.openai"];
  const listing = extension?.interface;
  assert.ok(listing, "The OpenAI interface is required");
  for (const [field, value, max] of [
    ["name", manifest.name, 64],
    ["description", manifest.description, 1024],
    ["displayName", listing.displayName, 30],
    ["shortDescription", listing.shortDescription, 30],
    ["longDescription", listing.longDescription, 4000],
    ["developerName", listing.developerName, 80],
  ]) {
    assert.ok(typeof value === "string" && value.trim() && [...value].length <= max, `${field} must contain 1-${max} characters`);
  }
  assert.equal(listing.category, "Business & Operations");
  assert.ok(Array.isArray(listing.capabilities) && listing.capabilities.length > 0 && listing.capabilities.length <= 20, "Provide 1-20 capability labels");
  for (const capability of listing.capabilities) {
    assert.ok(typeof capability === "string" && capability.trim() && [...capability].length <= 120, "Capability labels must contain 1-120 characters");
  }
  for (const field of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) {
    const value = listing[field];
    assert.ok(typeof value === "string" && value.length <= 1024, `${field} is required and must not exceed 1024 characters`);
    const url = new URL(value);
    assert.ok(url.protocol === "https:" && url.hostname && !url.username && !url.password, `${field} must be an HTTPS URL without credentials`);
  }
  assert.ok(Array.isArray(listing.defaultPrompt) && listing.defaultPrompt.length === 3, "Provide three default prompts");
  for (const prompt of listing.defaultPrompt) {
    assert.ok(typeof prompt === "string" && prompt.trim() && [...prompt].length <= 128, "Default prompts must contain 1-128 characters");
    assert.ok(!prompt.toLowerCase().replace(/[^a-z0-9]/g, "").includes("productionengine"), "Default prompts must not mention the app name");
  }
  assert.equal(new Set(listing.defaultPrompt.map((prompt) => prompt.trim().toLowerCase())).size, 3, "Default prompts must be unique");
  const cases = extension.review?.test_cases;
  for (const [kind, count] of [["positive", 5], ["negative", 3]]) {
    assert.ok(Array.isArray(cases?.[kind]) && cases[kind].length === count, `Provide ${count} ${kind} review cases`);
    for (const review of cases[kind]) {
      for (const field of ["description", "prompt", "expected_behavior"]) {
        assert.ok(typeof review[field] === "string" && review[field].trim(), `Every ${kind} review case needs ${field}`);
      }
      assert.ok([...review.description].length <= 4000, "Review descriptions must not exceed 4000 characters");
      if (kind === "positive") {
        assert.ok(typeof review.tools_triggered === "string" && review.tools_triggered.trim(), "Positive review cases need tools_triggered");
        for (const tool of review.tools_triggered.split(",").map((value) => value.trim())) {
          assert.ok(CHATGPT_TOOL_NAMES.has(tool), `Unknown review tool: ${tool}`);
        }
      }
    }
  }
  for (const field of ["composerIcon", "logo"]) {
    assert.equal(listing[field], "./assets/icon.png", `${field} must reference the packaged PNG asset`);
  }
  assert.ok(Buffer.isBuffer(icon) && icon.length >= 33 && icon.length <= 5 * 1024 * 1024, "PNG asset must be present and at most 5 MiB");
  assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Asset must have a PNG signature");
  assert.equal(icon.readUInt32BE(8), 13, "PNG must start with a complete IHDR chunk");
  assert.equal(icon.toString("ascii", 12, 16), "IHDR", "PNG must start with IHDR");
  const width = icon.readUInt32BE(16);
  const height = icon.readUInt32BE(20);
  assert.ok(width === height && width >= 48 && width <= 4096, "PNG asset must be square and 48-4096 pixels");
  assert.match(readme, new RegExp(`\\b${CHATGPT_TOOL_NAMES.size} read-only MCP tools\\b`), "README tool count must match the current ChatGPT allowlist");
}

async function packagePlugin() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../plugins/production-engine-chatgpt");
  const manifest = JSON.parse(await readFile(path.join(root, "plugin.json"), "utf8"));
  const mcp = JSON.parse(await readFile(path.join(root, "mcp.json"), "utf8"));
  const readme = await readFile(path.join(root, "README.md"), "utf8");
  const icon = await readFile(path.join(root, "assets/icon.png"));
  validatePackageManifest(manifest, readme, icon);
  assert.deepEqual(mcp.mcpServers, { "production-engine": { type: "streamable-http", url: "https://production-engine.com/api/mcp/openai" } });
  const skill = await readFile(path.join(root, "skills/production-workspace/SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: production-workspace\ndescription: /);
  for (const tool of CHATGPT_TOOL_NAMES) assert.ok(skill.includes(`\`${tool}\``), `Skill must document ${tool}`);
  const zip = new JSZip();
  const allowedFiles = new Set(["plugin.json", "mcp.json", "README.md", "assets/icon.png", "skills/production-workspace/SKILL.md"]);
  let files = 0;
  async function addDirectory(directory, relative = "") {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      assert.ok(!entry.isSymbolicLink(), "Do not bundle symlinks");
      const name = path.posix.join(relative, entry.name);
      assert.ok(!entry.name.startsWith(".") && !/\.(?:env|pem|key)$/i.test(entry.name), "Unexpected private package file");
      if (entry.isDirectory()) await addDirectory(path.join(directory, entry.name), name);
      else {
        assert.ok(allowedFiles.has(name), `Unexpected package file: ${name}`);
        const data = await readFile(path.join(directory, entry.name));
        if (/\.(?:md|json)$/.test(name)) assert.ok(!data.toString("utf8").includes("\u2014"), `Unapproved punctuation in ${name}`);
        zip.file(name, data); files += 1;
      }
    }
  }
  await addDirectory(root);
  assert.equal(files, allowedFiles.size, "The plugin package must contain every declared file");
  const output = path.resolve(process.argv[2] || `/tmp/production-engine-${manifest.version}.zip`);
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const reopened = await JSZip.loadAsync(await readFile(output));
  assert.deepEqual(Object.values(reopened.files).filter((entry) => !entry.dir).map((entry) => entry.name).sort(), [...allowedFiles].sort());
  console.log(`Validated ${files} plugin files, ${CHATGPT_TOOL_NAMES.size} read-only tools and 8 review cases. ZIP: ${output}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await packagePlugin();
