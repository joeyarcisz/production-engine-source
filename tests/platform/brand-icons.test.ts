import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import manifest from "../../app/manifest";

test("website icon letters match the current header monogram", () => {
  const header = readFileSync("components/marketing/ProductionEngineMark.tsx", "utf8");
  const path = header.match(/d="([^"]+)"/)![1];
  const letters = path.slice(path.indexOf("Z") + 1);
  assert.ok(readFileSync("app/icon.svg", "utf8").includes(`d="${letters}"`));
});

test("Apple and manifest icons are opaque squares with mask-safe centered artwork", async () => {
  for (const [file, size] of [["app/apple-icon1.png", 180], ["public/icons/production-engine-pe-1024.png", 1024]] as const) {
    const icon = sharp(file);
    const metadata = await icon.metadata();
    assert.equal(metadata.width, size);
    assert.equal(metadata.height, size);
    assert.equal(metadata.hasAlpha, false);
    assert.equal(metadata.space, "srgb");
    const { data, info } = await icon.raw().toBuffer({ resolveWithObject: true });
    let foreground = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (data[(y * size + x) * info.channels] > 80) {
          foreground++;
          assert.ok(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= size * 0.4, `${file}: foreground outside maskable safe circle`);
        }
      }
    }
    assert.ok(foreground > size * size * 0.1, "icon must contain visible artwork");
  }
  assert.equal(manifest().display, "browser");
  assert.ok(manifest().icons?.some(icon => icon.purpose === "maskable" && icon.sizes === "1024x1024"));
});

test("bookmark fallback files contain the current icon", async () => {
  const apple = readFileSync("app/apple-icon1.png");
  for (const file of ["public/apple-icon.png", "public/apple-touch-icon.png", "public/apple-touch-icon-precomposed.png"]) {
    assert.deepEqual(readFileSync(file), apple, file);
  }
  const ico = readFileSync("app/favicon.ico");
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  for (const [i, size] of [16, 32, 48].entries()) {
    const entry = 6 + i * 16;
    assert.equal(ico[entry], size);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const frame = ico.subarray(offset, offset + length);
    const expected = await sharp(readFileSync("app/icon.svg")).resize(size, size).png().toBuffer();
    assert.deepEqual(frame, expected);
  }
});
