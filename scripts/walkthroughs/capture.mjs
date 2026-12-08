/**
 * Captures clean, high-resolution footage for the onboarding walkthroughs,
 * plus a timeline of what happened on screen. A separate composition step
 * (scripts/walkthroughs/compose.mjs) turns the pair into the finished video:
 * camera zooms onto each target, a drawn cursor with click ripples, and
 * numbered step cards. Nothing is drawn into the page itself.
 *
 *   node scripts/walkthroughs/capture.mjs <id> [id ...]
 *
 * Runs against a LOCAL build signed in as the Northstar Pictures demo
 * workspace (scripts/walkthroughs/provision-demo.ts). Output lands outside the
 * repo in OUT_DIR/<id>/: frames/, source.mp4 and timeline.json.
 *
 * Page loads are cut out: the capture clock stops while a page navigates and
 * starts again once it has settled, so the footage and every timeline entry
 * share one clock with no loading spinners in it.
 */
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { WALKTHROUGHS } from "./walkthrough-scripts.mjs";

const BASE = process.env.WALK_BASE_URL ?? "http://localhost:3100";
const OUT_DIR =
  process.env.WALK_OUT_DIR ?? path.join(os.homedir(), "Movies", "PE Walkthroughs", "v3");
const session = JSON.parse(fs.readFileSync(process.env.WALK_SESSION ?? ".e2e/walk-session.json", "utf8"));
// WALK_DRY=1 runs a script without recording, to check every target resolves.
const DRY = process.env.WALK_DRY === "1";
const { token } = session;

// A 1280x720 viewport keeps the app's text large relative to the frame; the
// 2.5x device scale gives 3200x1800 source pixels, enough for a 1.9x zoom in
// a 1920x1080 video without softening.
const VIEWPORT = { width: 1280, height: 720 };
const SCALE = 2.5;
const FPS = 30;
// How long the composed camera takes to reach a new framing (compose.mjs).
const CAMERA_MS = 1100;

// Links the app builds from its own origin (an invite link, the MCP setup
// command) would read localhost in a local take; show the address a real
// workspace shows instead. Only read-only text is touched, never a field
// someone types into.
const PUBLIC_ORIGIN = "https://production-engine.com";

const INIT = `
try { localStorage.setItem("pe.onboarding.welcomeDismissed", "1"); } catch {}
setInterval(() => {
  const b = document.querySelector('button[aria-label^="Walkthrough videos"]');
  if (b && b.parentElement && b.parentElement.style.display !== "none") b.parentElement.style.display = "none";
}, 50);
setInterval(() => {
  const local = location.origin;
  const walker = document.createTreeWalker(document.body || document, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue.includes(local)) n.nodeValue = n.nodeValue.split(local).join("${PUBLIC_ORIGIN}");
  }
  for (const f of document.querySelectorAll("input[readonly], textarea[readonly]")) {
    if (f.value.includes(local)) f.value = f.value.split(local).join("${PUBLIC_ORIGIN}");
  }
}, 150);
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The capture clock: wall time minus every stretch spent paused. */
function createClock() {
  const start = Date.now() / 1000;
  let pausedAt = null;
  let pausedTotal = 0;
  return {
    now(wall = Date.now() / 1000) {
      const until = pausedAt ?? wall;
      return Math.max(0, Math.min(wall, until) - start - pausedTotal);
    },
    isPausedAt(wall) {
      return pausedAt !== null && wall >= pausedAt;
    },
    pause() {
      if (pausedAt === null) pausedAt = Date.now() / 1000;
    },
    resume() {
      if (pausedAt === null) return;
      pausedTotal += Date.now() / 1000 - pausedAt;
      pausedAt = null;
    },
  };
}

async function settle(page, ms = 350, { pulse = true } = {}) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  // Streamed sections render a pulsing placeholder first; wait them out so a
  // cut never lands on a half-loaded page. Only behind a cut: after a plain
  // click the clock is running, and a pulse that means "working" (the
  // estimator's progress panel) would hold the video still for the timeout.
  if (pulse) {
    await page
      .waitForFunction(() => !document.querySelector(".animate-pulse, [aria-busy='true']"), null, { timeout: 8000 })
      .catch(() => {});
  }
  await sleep(ms);
}

/**
 * Restarts the clock after a cut and forces one repaint. The screencast sends
 * a frame only when the page repaints, so a page that sits still after a cut
 * would keep showing the last frame from before it until something moved.
 */
async function resume(page, clock) {
  clock.resume();
  await page
    .evaluate(
      () =>
        new Promise((done) => {
          const dot = document.createElement("div");
          dot.style.cssText =
            "position:fixed;left:0;top:0;width:2px;height:2px;background:rgba(0,0,0,.01);pointer-events:none;z-index:2147483647";
          document.body.appendChild(dot);
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              dot.remove();
              requestAnimationFrame(() => done());
            }),
          );
        }),
    )
    .catch(() => {});
}

/**
 * The helper each walkthrough script drives. Targets are either a Playwright
 * locator or visible text; boxes are recorded in viewport CSS pixels.
 */
function createDirector(page, clock, timeline, missing) {
  let mouse = { x: VIEWPORT.width * 0.62, y: VIEWPORT.height * 0.58 };
  let stepIndex = 0;
  const log = (entry) => timeline.events.push({ t: +clock.now().toFixed(3), ...entry });

  async function locate(target) {
    const loc =
      typeof target === "string"
        ? page.getByText(target, { exact: false }).filter({ visible: true }).first()
        : target.first();
    try {
      await loc.waitFor({ state: "visible", timeout: 6000 });
      let box = await loc.boundingBox();
      if (!box) throw new Error("no box");
      // Off screen or under a pinned header: glide the page so the target
      // sits mid-pane, instead of jumping, so the viewer sees where it is.
      if (!(await inView(loc, box))) {
        const top = await paneTop(loc);
        const want = Math.max(top + 16, (top + VIEWPORT.height - box.height) / 2);
        await wheel(box.y - want, 700);
        box = await settledBox(loc, box);
        // A pinned header inside the pane can still cover it; nudge until clear.
        for (let i = 0; i < 5 && !(await inView(loc, box)); i++) {
          await wheel(box.y < VIEWPORT.height / 2 ? -140 : 140, 300);
          box = await settledBox(loc, box);
        }
        // The wheel only scrolls what is under the mouse, so a list inside a
        // dialog may not have moved; scroll the target's own container.
        if (!(await inView(loc, box))) {
          log({ type: "scroll" });
          await loc.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
          await sleep(700);
          box = await settledBox(loc, box);
        }
      }
      return { loc, box };
    } catch {
      missing.push(String(target));
      if (DRY) await page.screenshot({ path: path.join(OUT_DIR, timeline.id, `miss-${missing.length}.png`) }).catch(() => {});
      return null;
    }
  }

  /** Top edge of the pane the target scrolls in (the app scrolls <main>). */
  function paneTop(loc) {
    return loc.evaluate((el) => {
      let top = 0;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) {
          top = Math.max(top, p.getBoundingClientRect().top);
        }
      }
      return top;
    });
  }

  /** True when the target is on screen and nothing is drawn over its center. */
  function inView(loc, box) {
    if (box.y < 0 || box.y + box.height > VIEWPORT.height - 12) return Promise.resolve(false);
    return loc.evaluate((el, b) => {
      const hit = document.elementFromPoint(b.x + b.width / 2, b.y + Math.min(b.height / 2, 20));
      return !!hit && (el === hit || el.contains(hit) || hit.contains(el));
    }, box);
  }

  async function settledBox(loc, box) {
    for (let i = 0; i < 25; i++) {
      await sleep(80);
      const next = await loc.boundingBox();
      if (!next) return box;
      const still = Math.abs(next.y - box.y) < 0.5;
      box = next;
      if (still) break;
    }
    return box;
  }

  async function wheel(dy, dur) {
    // The page moves under any highlight, so the composer drops it here.
    log({ type: "scroll" });
    const steps = Math.max(8, Math.round(dur / 16));
    for (let i = 1; i <= steps; i++) {
      const k = easeInOut(i / steps) - easeInOut((i - 1) / steps);
      await page.mouse.wheel(0, dy * k);
      await sleep(dur / steps);
    }
    await sleep(250);
  }

  const w = {
    page,
    async goto(route) {
      clock.pause();
      await page.goto(BASE + route, { waitUntil: "networkidle" }).catch(() => {});
      await settle(page, 500);
      await resume(page, clock);
      log({ type: "cut" });
    },
    /** Follows a link found by its text, since record ids differ per workspace. */
    async gotoLink(text, suffix = "") {
      const href = await page.$$eval(
        "a",
        (as, t) => as.find((a) => a.innerText.includes(t))?.getAttribute("href") ?? null,
        text,
      );
      if (!href) return missing.push(`link: ${text}`);
      await w.goto(href + suffix);
    },
    step(text) {
      stepIndex += 1;
      log({ type: "step", n: stepIndex, text });
    },
    /** Names the video for its opening card. */
    title(title, subtitle) {
      timeline.title = title;
      timeline.subtitle = subtitle;
    },
    outro(text) {
      timeline.outro = text;
    },
    async hold(ms) {
      await sleep(ms);
    },
    async moveTo(target, { dur = 900, dx = 0.5, dy = 0.5 } = {}) {
      const hit = await locate(target);
      if (!hit) return null;
      let to = { x: hit.box.x + hit.box.width * dx, y: hit.box.y + hit.box.height * dy };
      // A link that wraps onto two lines has a gap at its box's center; aim
      // at its first line instead.
      const line = await hit.loc
        .evaluate((el) => {
          const r = el.getClientRects();
          return r.length > 1 ? { x: r[0].x + r[0].width / 2, y: r[0].y + r[0].height / 2 } : null;
        })
        .catch(() => null);
      if (line && dx === 0.5 && dy === 0.5) to = line;
      const from = { ...mouse };
      const t0 = clock.now();
      const steps = Math.max(8, Math.round(dur / 16));
      for (let i = 1; i <= steps; i++) {
        const k = easeInOut(i / steps);
        await page.mouse.move(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
        await sleep(dur / steps);
      }
      mouse = to;
      log({ type: "move", t0: +t0.toFixed(3), x: +to.x.toFixed(1), y: +to.y.toFixed(1) });
      return hit;
    },
    /** Zooms the camera onto a target. pad is extra room around it in CSS px. */
    async focus(target, { pad = 90, ring = false } = {}) {
      const hit = await locate(target);
      if (!hit) return null;
      // The step card sits along the bottom of the video, and an unzoomed
      // camera cannot lift the page, so bring a low target up toward the
      // middle first (as far as the page scrolls).
      const center = hit.box.y + hit.box.height / 2;
      if (center > VIEWPORT.height * 0.6 && hit.box.height < VIEWPORT.height * 0.5) {
        await wheel(center - VIEWPORT.height * 0.42, 700);
        hit.box = await settledBox(hit.loc, hit.box);
      }
      const { x, y, width, height } = hit.box;
      log({ type: "focus", box: { x, y, w: width, h: height }, pad, ring });
      // Let the camera arrive before anything else moves.
      await sleep(CAMERA_MS);
      return hit;
    },
    async unfocus() {
      log({ type: "unfocus" });
      await sleep(CAMERA_MS);
    },
    async click(target, { nav = false, dur = 900 } = {}) {
      const hit = await w.moveTo(target, { dur });
      if (!hit) return null;
      await sleep(180);
      log({ type: "click", x: +mouse.x.toFixed(1), y: +mouse.y.toFixed(1) });
      await page.mouse.down();
      await sleep(90);
      if (nav) {
        const settled = page.waitForLoadState("networkidle").catch(() => {});
        await page.mouse.up();
        await sleep(250);
        clock.pause();
        await settled;
        await settle(page, 450);
        await resume(page, clock);
        log({ type: "cut" });
      } else {
        await page.mouse.up();
        await settle(page, 300, { pulse: false });
      }
      return hit;
    },
    async type(target, text, { delay = 55, clear = false } = {}) {
      const hit = await w.click(target, { dur: 700 });
      if (!hit) return null;
      if (clear) {
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.press("Backspace");
      }
      await page.keyboard.type(text, { delay });
      await sleep(250);
      return hit;
    },
    /** Sets a field that typing handles badly (dates, times), after the cursor gets there. */
    async fill(target, value) {
      const hit = await w.click(target, { dur: 700 });
      if (!hit) return null;
      await hit.loc.fill(value).catch(() => missing.push(`fill: ${String(target)}`));
      await sleep(300);
      return hit;
    },
    async scroll(dy, { dur = 900 } = {}) {
      await wheel(dy, dur);
    },
    /** Picks an option in a native select; the list itself never renders in a capture. */
    async choose(target, label) {
      const hit = await w.moveTo(target, { dur: 700 });
      if (!hit) return null;
      await sleep(150);
      log({ type: "click", x: +mouse.x.toFixed(1), y: +mouse.y.toFixed(1) });
      await hit.loc.selectOption({ label }).catch(() => missing.push(`option: ${label}`));
      await settle(page, 300, { pulse: false });
      return hit;
    },
    /** Pastes a block of text in one go, the way a user drops in an email. */
    async paste(target, text) {
      const hit = await w.click(target, { dur: 700 });
      if (!hit) return null;
      await sleep(200);
      await page.keyboard.insertText(text);
      await sleep(400);
      return hit;
    },
    /**
     * Waits for slow work (an AI run) with the clock stopped, so the video
     * skips the wait. The composition marks the skip with how long it took.
     */
    /**
     * Waits off camera and cuts the wait out. quiet drops the "later" chip,
     * for a short wait the viewer does not need told about.
     */
    async waitFor(target, { timeout = 300_000, quiet = false } = {}) {
      const loc =
        typeof target === "string" ? page.getByText(target, { exact: false }).first() : target.first();
      const t0 = Date.now();
      clock.pause();
      const ok = await loc.waitFor({ state: "visible", timeout }).then(() => true, () => false);
      await settle(page, 500);
      await resume(page, clock);
      if (!ok) missing.push(`waited for: ${String(target)}`);
      log({ type: "skip", seconds: Math.round((Date.now() - t0) / 1000), ...(quiet ? { quiet } : {}) });
      log({ type: "cut" });
      return ok;
    },
  };
  return w;
}

async function capture(browser, id) {
  const script = WALKTHROUGHS[id];
  if (!script) throw new Error(`No walkthrough script named ${id}`);
  const dir = path.join(OUT_DIR, id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "frames"), { recursive: true });

  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.addCookies([
    { name: "pe_session", value: token, domain: new URL(BASE).hostname, path: "/" },
  ]);
  await context.addInitScript(INIT);
  const page = await context.newPage();
  // The app confirms a few actions with the browser's own dialog; a user
  // would press OK.
  page.on("dialog", (d) => d.accept().catch(() => {}));

  // Land on the first page before the clock starts, so the video opens on a
  // finished screen rather than a blank tab.
  const start = typeof script.start === "function" ? script.start(session) : script.start;
  await page.goto(BASE + (start ?? "/app"), { waitUntil: "networkidle" }).catch(() => {});
  await settle(page, 600);
  await page.mouse.move(VIEWPORT.width * 0.62, VIEWPORT.height * 0.58);

  const clock = createClock();
  const timeline = { id, viewport: VIEWPORT, scale: SCALE, events: [] };
  const missing = [];
  const frames = [];

  if (DRY) {
    const w = createDirector(page, clock, timeline, missing);
    try {
      await script.run(w);
    } catch (err) {
      missing.push(`threw: ${err.message.split("\n")[0]}`);
    }
    await page.screenshot({ path: path.join(dir, "dry-end.png") });
    await context.close();
    console.log(`${id} (dry): ${clock.now().toFixed(1)}s, ${timeline.events.filter((e) => e.type === "step").length} steps`);
    if (missing.length) console.log(`  MISSING: ${missing.join(" | ")}`);
    return missing.length === 0;
  }
  const cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const wall = metadata.timestamp ?? Date.now() / 1000;
    if (clock.isPausedAt(wall)) return;
    const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, "frames", file), Buffer.from(data, "base64"));
    frames.push({ file, t: clock.now(wall) });
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 94,
    maxWidth: VIEWPORT.width * SCALE,
    maxHeight: VIEWPORT.height * SCALE,
  });
  await sleep(400);

  const w = createDirector(page, clock, timeline, missing);
  await script.run(w);
  await sleep(600);
  const end = clock.now();
  await cdp.send("Page.stopScreencast").catch(() => {});
  await context.close();

  timeline.duration = +end.toFixed(3);
  timeline.steps = timeline.events.filter((e) => e.type === "step").length;
  fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify(timeline, null, 2));

  // Screencast frames arrive only when the page repaints, so each one is held
  // until the next; the concat list turns that into a constant-rate video.
  // A frame that is replaced within the same millisecond is dropped rather
  // than padded, so the video's length matches the timeline exactly.
  frames.sort((a, b) => a.t - b.t);
  const lines = ["ffconcat version 1.0"];
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : end;
    if (next - f.t < 0.001) return;
    lines.push(`file 'frames/${f.file}'`, `duration ${(next - f.t).toFixed(4)}`);
  });
  // The concat demuxer ignores the last entry's duration unless the file is
  // listed once more; -t below trims the extra back off.
  lines.push(`file 'frames/${frames.at(-1).file}'`);
  fs.writeFileSync(path.join(dir, "frames.ffconcat"), lines.join("\n") + "\n");
  execFileSync(
    "ffmpeg",
    [
      "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "frames.ffconcat",
      "-vf", `fps=${FPS},scale=${VIEWPORT.width * SCALE}:${VIEWPORT.height * SCALE}:flags=lanczos,format=yuv420p`,
      "-t", end.toFixed(3), "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-movflags", "+faststart", "source.mp4",
    ],
    { cwd: dir },
  );

  console.log(`${id}: ${timeline.duration}s, ${frames.length} frames, ${timeline.steps} steps -> ${dir}`);
  if (missing.length) console.log(`  MISSING: ${missing.join(" | ")}`);
  return missing.length === 0;
}

const ids = process.argv.slice(2);
if (ids.length === 0) {
  console.error(`Usage: node scripts/walkthroughs/capture.mjs <id ...>\nKnown: ${Object.keys(WALKTHROUGHS).join(", ")}`);
  process.exit(1);
}
const browser = await chromium.launch();
let ok = true;
for (const id of ids) ok = (await capture(browser, id)) && ok;
await browser.close();
process.exit(ok ? 0 : 2);
