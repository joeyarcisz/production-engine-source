/**
 * Turns a capture (scripts/walkthroughs/capture.mjs) into a HyperFrames
 * composition: an opening card, the footage in a framed window with a camera
 * that zooms onto each target, a drawn cursor with click ripples, numbered
 * step cards, and a closing card.
 *
 *   node scripts/walkthroughs/compose.mjs <id> [id ...]
 *   cd "<OUT_DIR>/<id>/hf" && npx hyperframes check && npx hyperframes render
 *
 * The composition is generated from timeline.json, so the same template makes
 * every walkthrough. Output stays outside the repo with the footage.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OUT_DIR =
  process.env.WALK_OUT_DIR ?? path.join(os.homedir(), "Movies", "PE Walkthroughs", "v3");
const SHARED = path.join(OUT_DIR, "_shared");

// Canvas and the framed window the footage sits in at rest.
const W = 1920;
const H = 1080;
const WIN = { x: 160, y: 56, w: 1600, h: 900 };
// The camera centers targets a little above the middle, clear of the step card.
const FOCUS_CENTER = { x: W / 2, y: 452 };
const FOCUS_AREA = { w: W * 0.86, h: 800 };
const MAX_ZOOM = 1.9;

const INTRO = 2.4; // footage starts here, under the opening card's exit
const OUTRO = 3.4;

const PAPER = "#ece5d6";
const INK = "#23201c";
const CREAM = "#f4efe3";
const ACCENT = "#d6961c";
const MUTED = "#6f675b";
// The accent darkened enough to read as text on paper.
const ACCENT_TEXT = "#94650f";

function sharedAssets() {
  fs.mkdirSync(SHARED, { recursive: true });
  const gsap = path.join(SHARED, "gsap.min.js");
  if (!fs.existsSync(gsap)) {
    execFileSync("curl", ["-sSfL", "-o", gsap, "https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"]);
  }
  // The app's own faces (Rajdhani headings, Inter body), latin subset, taken
  // from the local production build so the video matches the product.
  const wanted = {
    "rajdhani-600.woff2": /Rajdhani;font-style:normal;font-weight:600;[^}]*?url\(\.\.\/media\/([^)]+)\)[^}]*unicode-range:U\+\?\?,/,
    "rajdhani-700.woff2": /Rajdhani;font-style:normal;font-weight:700;[^}]*?url\(\.\.\/media\/([^)]+)\)[^}]*unicode-range:U\+\?\?,/,
    "inter.woff2": /Inter;font-style:normal;font-weight:100 900;[^}]*?url\(\.\.\/media\/([^)]+)\)[^}]*unicode-range:U\+\?\?,/,
  };
  const missing = Object.keys(wanted).filter((f) => !fs.existsSync(path.join(SHARED, f)));
  if (missing.length === 0) return;
  const cssFiles = fs
    .readdirSync(".next/static/chunks")
    .filter((f) => f.endsWith(".css"))
    .map((f) => fs.readFileSync(path.join(".next/static/chunks", f), "utf8"));
  for (const name of missing) {
    const hit = cssFiles.map((css) => css.match(wanted[name])).find(Boolean);
    if (!hit) throw new Error(`Font ${name} not found in the local build; run npm run build first.`);
    fs.copyFileSync(path.join(".next/static/media", hit[1]), path.join(SHARED, name));
  }
}

function ensureProject(dir) {
  if (!fs.existsSync(path.join(dir, "hyperframes.json"))) {
    fs.rmSync(dir, { recursive: true, force: true });
    execFileSync(
      "npx",
      ["-y", "hyperframes@latest", "init", dir, "--non-interactive", "--example=blank", "--skill=general-video"],
      { stdio: "ignore" },
    );
  }
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
}

/** Camera transform that frames a viewport-space box inside the canvas. */
function cameraFor(box, pad, k) {
  const bw = (box.w + pad * 2) * k;
  const bh = (box.h + pad * 2) * k;
  let s = Math.min(FOCUS_AREA.w / bw, FOCUS_AREA.h / bh, MAX_ZOOM);
  s = Math.max(1, s);
  const cx = WIN.x + (box.x + box.w / 2) * k;
  const cy = WIN.y + (box.y + box.h / 2) * k;
  let x = FOCUS_CENTER.x - s * cx;
  let y = FOCUS_CENTER.y - s * cy;
  // Once the window is wider or taller than the frame, never show past its
  // edges; otherwise keep it centered on that axis. The one exception is the
  // bottom: a target on the last line of a page that cannot scroll may lift
  // the window clear of the step card, showing paper below it.
  const winW = s * WIN.w;
  const winH = s * WIN.h;
  if (winW >= W) x = Math.min(-s * WIN.x, Math.max(W - s * (WIN.x + WIN.w), x));
  else x = (W - winW) / 2 - s * WIN.x;
  if (winH >= H) y = Math.min(-s * WIN.y, Math.max(H - 150 - s * (WIN.y + WIN.h), y));
  else y = Math.min(Math.max(y, H - 150 - s * (WIN.y + WIN.h)), 40 - s * WIN.y);
  return { s: +s.toFixed(4), x: +x.toFixed(1), y: +y.toFixed(1) };
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function build(timeline) {
  const { viewport, events } = timeline;
  const k = WIN.w / viewport.width;
  const T = (t) => +(INTRO + t).toFixed(3);
  const footageEnd = T(timeline.duration);
  const total = +(footageEnd + OUTRO).toFixed(2);
  const steps = events.filter((e) => e.type === "step");

  const tweens = [];
  const skips = [];
  const add = (line) => tweens.push(line);

  // Opening card out, window in.
  add(`tl.fromTo("#intro-inner", { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: "power3.out" }, 0.15);`);
  add(`tl.fromTo("#intro-rule", { scaleX: 0 }, { scaleX: 1, duration: 0.8, ease: "power2.inOut" }, 0.35);`);
  add(`tl.to("#intro-inner", { y: -40, opacity: 0, duration: 0.55, ease: "power2.in" }, ${INTRO - 0.35});`);
  add(`tl.to("#intro-bg", { opacity: 0, duration: 0.6, ease: "power1.inOut" }, ${INTRO - 0.1});`);
  add(`tl.fromTo("#stage", { scale: 0.94, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.9, ease: "power3.out" }, ${INTRO - 0.25});`);
  add(`tl.fromTo("#cursor", { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${INTRO + 0.4});`);

  // Camera, cursor, clicks, rings.
  let ringOn = false;
  const ringOff = (at) => {
    if (!ringOn) return;
    add(`tl.to("#ring", { opacity: 0, duration: 0.25 }, ${at});`);
    ringOn = false;
  };
  for (const e of events) {
    if (e.type === "focus") {
      const next = cameraFor(e.box, e.pad ?? 90, k);
      const at = T(e.t);
      add(`tl.to("#stage", { scale: ${next.s}, x: ${next.x}, y: ${next.y}, duration: 1.1, ease: "power3.inOut" }, ${at});`);
      ringOff(at);
      if (e.ring) {
        const p = 8;
        add(
          `tl.set("#ring", { left: ${((e.box.x - p) * k).toFixed(1)}, top: ${((e.box.y - p) * k).toFixed(1)}, width: ${((e.box.w + p * 2) * k).toFixed(1)}, height: ${((e.box.h + p * 2) * k).toFixed(1)} }, ${at});`,
        );
        add(`tl.fromTo("#ring", { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.45, ease: "power2.out" }, ${+(at + 0.7).toFixed(3)});`);
        ringOn = true;
      }
    } else if (e.type === "unfocus") {
      add(`tl.to("#stage", { scale: 1, x: 0, y: 0, duration: 1.0, ease: "power3.inOut" }, ${T(e.t)});`);
      ringOff(T(e.t));
    } else if (e.type === "cut") {
      ringOff(T(e.t) - 0.05);
    } else if (e.type === "step" || e.type === "scroll") {
      // A new step, or the page moving under the ring, ends its highlight.
      ringOff(T(e.t));
    } else if (e.type === "skip" && e.quiet) {
      // A short wait cut without comment.
    } else if (e.type === "skip") {
      // A wait the capture cut out: say how long it really took.
      const i = skips.length;
      const secs = e.seconds;
      const label =
        secs < 50 ? `${Math.max(5, Math.round(secs / 5) * 5)} seconds later` : secs < 90 ? "About a minute later" : `About ${Math.round(secs / 60)} minutes later`;
      skips.push(`<div id="skip-${i}" class="skip-chip"><span class="skip-dot"></span>${label}</div>`);
      const at = T(e.t);
      add(`tl.fromTo("#skip-${i}", { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: "power3.out" }, ${at});`);
      add(`tl.to("#skip-${i}", { y: -10, opacity: 0, duration: 0.35, ease: "power2.in" }, ${+(at + 2.2).toFixed(3)});`);
    } else if (e.type === "move") {
      const dur = Math.max(0.2, e.t - e.t0);
      add(`tl.to("#cursor", { x: ${(e.x * k).toFixed(1)}, y: ${(e.y * k).toFixed(1)}, duration: ${dur.toFixed(3)}, ease: "power2.inOut" }, ${T(e.t0)});`);
    } else if (e.type === "click") {
      const at = T(e.t);
      add(`tl.to("#cursor-shape", { scale: 0.82, duration: 0.09, ease: "power2.out" }, ${at});`);
      add(`tl.to("#cursor-shape", { scale: 1, duration: 0.18, ease: "power2.out" }, ${+(at + 0.12).toFixed(3)});`);
      add(`tl.set("#ripple", { left: ${(e.x * k).toFixed(1)}, top: ${(e.y * k).toFixed(1)} }, ${at});`);
      add(`tl.fromTo("#ripple-dot", { scale: 0.2, opacity: 0.85 }, { scale: 2.8, opacity: 0, duration: 0.6, ease: "power2.out" }, ${at});`);
    }
  }

  // Step cards: each holds until the next step begins.
  const stepCards = steps
    .map((s, i) => {
      const start = T(s.t);
      const end = i + 1 < steps.length ? T(steps[i + 1].t) : footageEnd - 0.3;
      const dur = +(end - start).toFixed(3);
      add(`tl.fromTo("#step-${i}-inner", { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: "power3.out" }, ${start});`);
      add(`tl.to("#step-${i}-inner", { y: -10, opacity: 0, duration: 0.3, ease: "power2.in" }, ${+(end - 0.32).toFixed(3)});`);
      return `
      <div id="step-${i}" class="clip step" data-start="${start}" data-duration="${dur}" data-track-index="${3 + (i % 2)}" data-layout-allow-caption-zone="true">
        <div class="step-row">
          <div id="step-${i}-inner" class="step-card">
            <div class="step-num"><span>${s.n}</span></div>
            <div class="step-body">
              <div class="step-count">Step ${s.n} of ${steps.length}</div>
              <div class="step-text">${esc(s.text)}</div>
            </div>
          </div>
        </div>
      </div>`;
    })
    .join("");

  // Closing card.
  const outroStart = +(footageEnd - 0.5).toFixed(3);
  add(`tl.fromTo("#outro-bg", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power1.inOut" }, ${outroStart});`);
  add(`tl.fromTo("#outro-inner", { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: "power3.out" }, ${+(outroStart + 0.35).toFixed(3)});`);

  const stepList = steps
    .map((s) => `<li><span class="li-num">${s.n}</span><span>${esc(s.text)}</span></li>`)
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${esc(timeline.title)}</title>
    <script src="assets/gsap.min.js"></script>
    <style>
      @font-face { font-family: "Rajdhani"; font-weight: 600; src: url("assets/rajdhani-600.woff2") format("woff2"); }
      @font-face { font-family: "Rajdhani"; font-weight: 700; src: url("assets/rajdhani-700.woff2") format("woff2"); }
      @font-face { font-family: "Inter"; font-weight: 100 900; src: url("assets/inter.woff2") format("woff2"); }
      body { margin: 0; background: ${PAPER}; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: ${PAPER};
        font-family: "Inter", sans-serif; color: ${INK}; }
      #backdrop { position: absolute; inset: 0;
        background: radial-gradient(1200px 700px at 50% 42%, #f6f1e6 0%, ${PAPER} 70%); }
      #stage { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; transform-origin: 0 0; }
      #window { position: absolute; left: ${WIN.x}px; top: ${WIN.y}px; width: ${WIN.w}px; height: ${WIN.h}px;
        border-radius: 12px; overflow: hidden; background: ${CREAM};
        box-shadow: 0 1px 0 rgba(35,32,28,.08), 0 24px 70px rgba(35,32,28,.22), 0 0 0 1px rgba(35,32,28,.14); }
      #footage { position: absolute; left: 0; top: 0; width: ${WIN.w}px; height: ${WIN.h}px; object-fit: fill; }
      #ring { position: absolute; left: 0; top: 0; width: 10px; height: 10px; border: 3px solid ${ACCENT};
        border-radius: 10px; box-shadow: 0 0 0 6px rgba(214,150,28,.18); opacity: 0; box-sizing: border-box; }
      #ripple { position: absolute; left: 0; top: 0; width: 0; height: 0; }
      #ripple-dot { position: absolute; left: -22px; top: -22px; width: 44px; height: 44px; border-radius: 50%;
        border: 3px solid ${ACCENT}; background: rgba(214,150,28,.18); opacity: 0; box-sizing: border-box; }
      #cursor { position: absolute; left: 0; top: 0; width: 30px; height: 40px; opacity: 0; }
      #cursor-shape { display: block; width: 30px; height: 40px; transform-origin: 4px 4px;
        filter: drop-shadow(0 3px 5px rgba(0,0,0,.35)); }
      .step { position: absolute; inset: 0; pointer-events: none; }
      .step-row { position: absolute; left: 0; right: 0; bottom: 30px; display: flex; justify-content: center; }
      .step-card { max-width: 1500px;
        display: flex; align-items: center; gap: 26px; padding: 24px 34px 24px 26px; box-sizing: border-box;
        background: rgba(31,29,26,.95); color: ${CREAM}; border-radius: 16px;
        box-shadow: 0 18px 50px rgba(0,0,0,.28); }
      .step-num { flex: 0 0 64px; height: 64px; border-radius: 50%; background: ${ACCENT}; color: ${INK};
        display: flex; align-items: center; justify-content: center; }
      .step-num span { font: 700 38px/1 "Rajdhani", sans-serif; }
      .step-body { min-width: 0; }
      .step-count { font: 600 21px/1 "Rajdhani", sans-serif; letter-spacing: .16em; text-transform: uppercase;
        color: #d9cfbd; margin-bottom: 10px; }
      .step-text { font: 600 36px/1.25 "Inter", sans-serif; letter-spacing: -.01em; }
      .card-bg { position: absolute; inset: 0; background: ${PAPER}; }
      .card { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
        padding: 0 200px; box-sizing: border-box; }
      .eyebrow { font: 600 26px/1 "Rajdhani", sans-serif; letter-spacing: .3em; text-transform: uppercase; color: ${MUTED}; }
      .title { font: 700 150px/.95 "Rajdhani", sans-serif; text-transform: uppercase; letter-spacing: .01em;
        margin: 26px 0 0; color: ${INK}; }
      #intro-rule { display: block; width: 100%; height: 3px; background: ${INK}; margin: 34px 0 34px; transform-origin: 0 50%; }
      .subtitle { font: 400 44px/1.3 "Inter", sans-serif; color: ${INK}; max-width: 1300px; }
      .meta { font: 600 26px/1 "Rajdhani", sans-serif; letter-spacing: .2em; text-transform: uppercase; color: ${ACCENT_TEXT}; margin-top: 40px; }
      .outro-title { font: 700 96px/1 "Rajdhani", sans-serif; text-transform: uppercase; margin: 24px 0 36px; }
      ol.recap { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; }
      ol.recap li { display: flex; align-items: baseline; gap: 20px; font: 400 34px/1.3 "Inter", sans-serif; }
      .li-num { font: 700 34px/1 "Rajdhani", sans-serif; color: ${ACCENT_TEXT}; min-width: 26px; }
      .skip-chip { position: absolute; top: 26px; left: 50%; margin-left: -210px; width: 420px; box-sizing: border-box;
        display: flex; align-items: center; justify-content: center; gap: 14px; padding: 14px 24px; opacity: 0;
        background: rgba(31,29,26,.95); color: ${CREAM}; border-radius: 999px; box-shadow: 0 12px 34px rgba(0,0,0,.25);
        font: 600 26px/1 "Rajdhani", sans-serif; letter-spacing: .12em; text-transform: uppercase; }
      .skip-dot { width: 12px; height: 12px; border-radius: 50%; background: ${ACCENT}; }
      .outro-cta { font: 600 32px/1.3 "Inter", sans-serif; margin-top: 44px; color: ${MUTED}; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-width="${W}" data-height="${H}" data-duration="${total}" data-fps="30">
      <div id="backdrop"></div>
      <div id="stage">
        <div id="window">
          <video id="footage" class="clip" src="assets/source.mp4" data-start="${INTRO}" data-duration="${timeline.duration}" data-media-start="0" data-track-index="1" muted playsinline></video>
          <div id="ring"></div>
          <div id="ripple"><div id="ripple-dot"></div></div>
          <div id="cursor"><svg id="cursor-shape" viewBox="0 0 30 40" aria-hidden="true">
            <path d="M3 2 L3 31 L10.5 24.2 L15.6 36 L20.4 33.9 L15.4 22.4 L25.6 22.4 Z" fill="${INK}" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>
          </svg></div>
        </div>
      </div>
      ${stepCards}
      ${skips.join("\n      ")}
      <div id="intro" class="clip" data-start="0" data-duration="${(INTRO + 0.6).toFixed(2)}" data-track-index="5">
        <div id="intro-bg" class="card-bg"></div>
        <div id="intro-inner" class="card">
          <div class="eyebrow">Production Engine walkthrough</div>
          <div class="title">${esc(timeline.title)}</div>
          <span id="intro-rule"></span>
          <div class="subtitle">${esc(timeline.subtitle)}</div>
          <div class="meta">${steps.length} steps</div>
        </div>
      </div>
      <div id="outro" class="clip" data-start="${outroStart}" data-duration="${(total - outroStart).toFixed(3)}" data-track-index="6">
        <div id="outro-bg" class="card-bg"></div>
        <div id="outro-inner" class="card">
          <div class="eyebrow">Recap</div>
          <div class="outro-title">${esc(timeline.title)}</div>
          <ol class="recap">${stepList}</ol>
          <div class="outro-cta">${esc(timeline.outro)}</div>
        </div>
      </div>
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      tl.set("#cursor", { x: ${(viewport.width * 0.62 * k).toFixed(1)}, y: ${(viewport.height * 0.58 * k).toFixed(1)} }, 0);
      ${tweens.join("\n      ")}
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

sharedAssets();
const ids = process.argv.slice(2);
for (const id of ids) {
  const dir = path.join(OUT_DIR, id);
  const timeline = JSON.parse(fs.readFileSync(path.join(dir, "timeline.json"), "utf8"));
  const hf = path.join(dir, "hf");
  ensureProject(hf);
  for (const f of ["gsap.min.js", "rajdhani-600.woff2", "rajdhani-700.woff2", "inter.woff2"]) {
    fs.copyFileSync(path.join(SHARED, f), path.join(hf, "assets", f));
  }
  fs.copyFileSync(path.join(dir, "source.mp4"), path.join(hf, "assets", "source.mp4"));
  fs.writeFileSync(path.join(hf, "index.html"), build(timeline));
  console.log(`${id}: composition written to ${hf}`);
}
