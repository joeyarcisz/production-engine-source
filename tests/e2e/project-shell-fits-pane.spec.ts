/**
 * A project tab shorter than the pane must not scroll, and a taller one must.
 *
 * The scroller is the app pane (.app-shell-main): a viewport minus the top bar
 * (48px, 52px below 1024px). ProjectShell used to floor itself at the viewport
 * (min-h-screen), so every short tab scrolled one top bar's height into empty
 * paper. The rule in app/globals.css now grows the shell to the pane floor and
 * never shrinks it. Measure the pane, not the document: the app shell pins the
 * document to the viewport, so document height never shows the overflow.
 */
import { expect, test, type Page } from "@playwright/test";
import { gotoApp, requireEnv, seedFixture, signIn, skipUnless } from "./helpers/env";

// An empty reference workspace: short on every seeded project at every width.
const SHORT_TAB = "creative-notes";

/**
 * One synchronous read of the pane. With `tallBlock`, a block of that height is
 * appended to the shell's <main> first, standing in for a long tab (the
 * Production Book) so the expected scroll does not depend on what the seed
 * holds, and the pane is scrolled to its end. All of it happens inside one
 * evaluate because React drops the foreign node when the page's streamed
 * content lands, and the pane scrolls smoothly, so a later read would race both.
 */
function measure(page: Page, tallBlock = 0) {
  return page.evaluate((blockHeight) => {
    const pane = document.querySelector(".app-shell-main");
    const shell = pane?.querySelector(":scope > .project-shell");
    const main = shell?.querySelector(":scope > main");
    if (!pane || !shell || !main) throw new Error("project shell is not a direct child of the app pane");
    let block: HTMLElement | null = null;
    if (blockHeight) {
      block = document.createElement("div");
      block.style.height = `${blockHeight}px`;
      main.appendChild(block);
      pane.scrollTo({ top: pane.scrollHeight, behavior: "instant" });
    }
    const paneBox = pane.getBoundingClientRect();
    const result = {
      overflow: pane.scrollHeight - pane.clientHeight,
      paneTop: Math.round(paneBox.top),
      paneBottom: Math.round(paneBox.bottom),
      shellBottom: Math.round(shell.getBoundingClientRect().bottom),
      stickyTop: Math.round(shell.firstElementChild!.getBoundingClientRect().top),
      blockBottom: block ? Math.round(block.getBoundingClientRect().bottom) : null,
      // On phones <main> keeps its last content clear of the binder's footer tabs.
      mainPadBottom: Math.round(parseFloat(getComputedStyle(main).paddingBottom)),
    };
    block?.remove();
    return result;
  }, tallBlock);
}

test.describe("project shell fits the pane", () => {
  test.beforeEach(async ({ page }) => {
    skipUnless("tenantA", "seedFixture");
    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  });

  // Runs at each project's viewport: 1440x1000 under the 48px desktop top bar,
  // 390x844 under the 52px phone one.
  test("a short tab reaches the pane floor without scrolling", async ({ page }) => {
    await gotoApp(page, `/app/production/projects/${seedFixture().a.projectId}/${SHORT_TAB}`);
    await expect(page.getByRole("heading", { name: "Creative Notes" })).toBeVisible();

    const m = await measure(page);
    expect(m.overflow, "a short project tab scrolls past its content").toBe(0);
    expect(m.shellBottom, "the shell stops short of the pane floor").toBe(m.paneBottom);
  });

  test("a tab taller than the pane still scrolls it, rows pinned", async ({ page }) => {
    await gotoApp(page, `/app/production/projects/${seedFixture().a.projectId}/${SHORT_TAB}`);
    await expect(page.getByRole("heading", { name: "Creative Notes" })).toBeVisible();

    const m = await measure(page, 2000);
    expect(m.overflow, "a long tab no longer scrolls the pane").toBeGreaterThan(0);
    // Scrolled to the end, the last of the content sits on the pane floor, or
    // just above the binder's footer tabs on phones: no dead space after it,
    // and none of it cut off.
    expect(m.blockBottom).toBe(m.paneBottom - m.mainPadBottom);
    expect(m.shellBottom).toBe(m.paneBottom);
    // The shell grew with its content instead of stopping at the pane, so the
    // sticky rows still hold the top of the pane at the bottom of the page.
    expect(m.stickyTop).toBe(m.paneTop);
  });
});
