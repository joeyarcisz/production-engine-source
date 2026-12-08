/**
 * Generate the sitewide 1200x630 share card from the same PE mark as the header.
 * Run: node scripts/generate-opengraph-image.mjs
 *
 * Matches brand-toolkit OGCard (dark): nameplate monogram, wordmark, tagline.
 * Writes app/opengraph-image.png and app/opengraph-image.alt.txt.
 */
import { createElement as h } from "react";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ImageResponse } from "next/og.js";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const component = readFileSync(join(root, "components/marketing/ProductionEngineMark.tsx"), "utf8"); // pragma: allowlist secret
const path = component.match(/d="([^"]+)"/)?.[1];
if (!path || !path.startsWith("M0 0h86l14 14v86H14L0 86Z")) {
  throw new Error("Header monogram geometry changed; review the share card before generating.");
}

const ALT = "PE brand mark";
const WIDTH = 1200;
const HEIGHT = 630;
const INK = "#f0ebdd";
const GROUND = "#0c0c0c";
const WORDMARK_TOP = "PRODUCTION"; // pragma: allowlist secret
const WORDMARK_BOTTOM = "ENGINE";
const TAGLINE = "Powering commercial film & photo productions"; // pragma: allowlist secret

const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <path fill="${INK}" fill-rule="evenodd" d="${path}"/>
</svg>`;
const markPng = await sharp(Buffer.from(markSvg)).resize(220, 220).png().toBuffer();
const markSrc = `data:image/png;base64,${markPng.toString("base64")}`;

async function loadRajdhani(weightFile) {
  const url = `https://github.com/google/fonts/raw/refs/heads/main/ofl/rajdhani/${weightFile}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${weightFile}: ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

const [bold, medium] = await Promise.all([
  loadRajdhani("Rajdhani-Bold.ttf"),
  loadRajdhani("Rajdhani-Medium.ttf"),
]);

const response = new ImageResponse(
  h(
    "div",
    {
      style: {
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        backgroundColor: GROUND,
        display: "flex",
        padding: "32px",
      },
    },
    h(
      "div",
      {
        style: {
          width: "1136px",
          height: "566px",
          border: "1px solid rgba(240, 235, 221, 0.5)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "36px 48px 32px",
          color: INK,
          fontFamily: "Rajdhani",
        },
      },
      h(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            gap: 64,
            paddingLeft: 16,
          },
        },
        h("img", { src: markSrc, width: 220, height: 220 }),
        h(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
            },
          },
          h(
            "div",
            {
              style: {
                fontSize: 88,
                fontWeight: 700,
                letterSpacing: "0.04em",
                lineHeight: 0.95,
              },
            },
            WORDMARK_TOP,
          ),
          h(
            "div",
            {
              style: {
                fontSize: 88,
                fontWeight: 700,
                letterSpacing: "0.04em",
                lineHeight: 0.95,
              },
            },
            WORDMARK_BOTTOM,
          ),
          h(
            "div",
            {
              style: {
                marginTop: 18,
                fontSize: 18,
                fontWeight: 500,
                letterSpacing: "0.08em",
                opacity: 0.75,
                textTransform: "uppercase",
              },
            },
            TAGLINE,
          ),
        ),
      ),
    ),
  ),
  {
    width: WIDTH,
    height: HEIGHT,
    fonts: [
      { name: "Rajdhani", data: bold, weight: 700, style: "normal" },
      { name: "Rajdhani", data: medium, weight: 500, style: "normal" },
    ],
  },
);

const png = Buffer.from(await response.arrayBuffer());
const flattened = await sharp(png).flatten({ background: GROUND }).png().toBuffer();
writeFileSync(join(root, "app/opengraph-image.png"), flattened);
writeFileSync(join(root, "app/opengraph-image.alt.txt"), `${ALT}\n`);
console.log(`Generated app/opengraph-image.png: ${WIDTH}x${HEIGHT}`);
