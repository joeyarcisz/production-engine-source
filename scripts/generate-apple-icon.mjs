/**
 * Generate website icons from the same outlined PE letters as the header mark.
 * Run: node scripts/generate-apple-icon.mjs
 * The 1200x630 share card is scripts/generate-opengraph-image.mjs.
 *
 * Apple web icons use an opaque, unmasked square. The OS supplies its mask.
 * The centered letters fit inside the manifest maskable icon's 80% safe circle.
 * Native layered Icon Composer assets are a separate distribution format.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const component = readFileSync(join(root, "components/marketing/ProductionEngineMark.tsx"), "utf8");
const path = component.match(/d="([^"]+)"/)?.[1];
if (!path || !path.startsWith("M0 0h86l14 14v86H14L0 86Z")) {
  throw new Error("Header monogram geometry changed; review icon composition before generating.");
}
// Reuse the letter cutouts, including the P counter, without baking the
// header nameplate's corner shape into an OS-masked app icon.
const letters = path.slice(path.indexOf("Z") + 1);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Production Engine">
  <rect width="100" height="100" fill="#0a0a0a"/>
  <path fill="#eae3d2" fill-rule="evenodd" transform="translate(50 50) scale(.92) translate(-50 -50)" d="${letters}"/>
</svg>
`;
writeFileSync(join(root, "app/icon.svg"), svg);
mkdirSync(join(root, "public/icons"), { recursive: true });
for (const [size, file] of [[180, "app/apple-icon1.png"], [180, "public/apple-icon.png"], [180, "public/apple-touch-icon.png"], [180, "public/apple-touch-icon-precomposed.png"], [1024, "public/icons/production-engine-pe-1024.png"]]) {
  await sharp(Buffer.from(svg)).resize(size, size).flatten({ background: "#0a0a0a" }).removeAlpha().toColourspace("srgb").png().toFile(join(root, file));
  console.log(`Generated ${file}: ${size}x${size}, opaque sRGB`);
}

// Real ICO fallback for bookmark clients that do not consume SVG favicons.
const sizes = [16, 32, 48];
const frames = await Promise.all(sizes.map(size => sharp(Buffer.from(svg)).resize(size, size).png().toBuffer()));
const directory = Buffer.alloc(6 + 16 * frames.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(frames.length, 4);
let offset = directory.length;
frames.forEach((frame, i) => {
  const entry = 6 + i * 16;
  directory[entry] = sizes[i];
  directory[entry + 1] = sizes[i];
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(frame.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += frame.length;
});
writeFileSync(join(root, "app/favicon.ico"), Buffer.concat([directory, ...frames]));
