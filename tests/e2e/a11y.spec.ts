/**
 * Accessibility floor (05-VERIFICATION-MATRIX section 4.7): keyboard nav for
 * the shell / drawer / client link, visible focus states, and aria-live on
 * async status. All checks are hand-rolled (no axe, no new dependencies).
 *
 * Public-page keyboard and focus checks run today; anything needing an
 * authenticated shell or a live model call is capability-gated via
 * helpers/env.ts.
 */
import { expect, test, type Page } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

interface FocusInfo {
  tag: string;
  id: string;
  text: string;
  ariaLabel: string | null;
  href: string | null;
  focusVisible: boolean;
  outlineStyle: string;
  boxShadow: string;
}

async function focusedElement(page: Page): Promise<FocusInfo | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return null;
    const style = getComputedStyle(el);
    return {
      tag: el.tagName,
      id: el.id ?? "",
      text: (el.textContent ?? "").trim().slice(0, 80),
      ariaLabel: el.getAttribute("aria-label"),
      href: el.getAttribute("href"),
      focusVisible: el.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      boxShadow: style.boxShadow,
    };
  });
}

/** Press Tab until the focused element satisfies the predicate. */
async function tabUntil(
  page: Page,
  predicate: (info: FocusInfo) => boolean,
  maxTabs = 30
): Promise<FocusInfo | null> {
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press("Tab");
    const info = await focusedElement(page);
    if (info && predicate(info)) return info;
  }
  return null;
}

/** Hand-rolled visible-focus check: keyboard focus must paint an indicator. */
function expectVisibleFocus(info: FocusInfo, label: string): void {
  expect(info.focusVisible, `${label}: keyboard focus should match :focus-visible`).toBeTruthy();
  expect(
    info.outlineStyle !== "none" || info.boxShadow !== "none",
    `${label}: focused element must show an outline or focus ring (outline=${info.outlineStyle}, boxShadow=${info.boxShadow})`
  ).toBeTruthy();
}

/** Interactive controls with no accessible name, per page. Hand-rolled, no axe. */
async function namelessControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>("a[href], button, input, textarea, select")
    );
    return controls
      .filter((el) => {
        if (el.getAttribute("type") === "hidden") return false;
        if (el.getAttribute("aria-hidden") === "true") return false;
        if (el.closest('[aria-hidden="true"]')) return false;
        const labelled =
          el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent?.trim();
        const name =
          el.getAttribute("aria-label") ||
          el.getAttribute("aria-labelledby") ||
          labelled ||
          el.textContent?.trim() ||
          (el as HTMLInputElement).placeholder ||
          el.getAttribute("title");
        return !name || !String(name).trim();
      })
      .map((el, index) => `${el.tagName.toLowerCase()}#${el.id || index}`);
  });
}

test.describe("public surfaces: keyboard nav + visible focus (run today)", () => {
  test("landing page is keyboard navigable with visible focus states", async ({ page }) => {
    await page.goto("/");

    // First Tab lands on a real control, not a focus trap or nothing.
    await page.keyboard.press("Tab");
    const first = await focusedElement(page);
    expect(first, "first Tab must focus an interactive element").toBeTruthy();
    expectVisibleFocus(first!, "landing first tab stop");

    // The primary nav actions are reachable by keyboard alone.
    const signInLink = await tabUntil(page, (info) => /sign in/i.test(info.text));
    expect(signInLink, "Sign in must be keyboard reachable").toBeTruthy();
    expectVisibleFocus(signInLink!, "landing Sign in link");
  });

  test("estimator samples are keyboard operable and programmatically labeled", async ({
    page,
  }) => {
    await page.goto("/estimator");

    // The brief picker is a named radio group, not a row of loose buttons.
    await expect(page.getByRole("radiogroup", { name: "Pick a brief" })).toBeVisible();

    // Keyboard-only path: Tab to the second brief, focus is visible, and
    // Enter selects it and swaps the estimate on the right.
    const second = await tabUntil(page, (info) => /regional bank tv spot/i.test(info.text));
    expect(second, "a sample brief must be keyboard reachable").toBeTruthy();
    expectVisibleFocus(second!, "estimator sample brief");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("radio", { name: /Regional bank TV spot/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("heading", { level: 2, name: /Regional Bank/i })).toBeVisible();
  });

  test("client decision link failure state is keyboard recoverable", async ({ page }) => {
    await page.goto("/estimate/options/definitely-not-a-real-token");

    // Wait for the repair state to actually paint before tabbing. Without this
    // the tab sweep can start on a pre-hydration document, find nothing, and
    // fail as "the link is missing" when it is merely not there yet.
    await expect(page.getByRole("link", { name: "Contact production team" })).toBeVisible({
      timeout: 30_000,
    });

    // The one repair action must be reachable and visibly focused.
    const contact = await tabUntil(page, (info) => /contact production team/i.test(info.text));
    expect(contact, "Contact production team must be keyboard reachable").toBeTruthy();
    expectVisibleFocus(contact!, "decision-link contact action");
    expect(contact!.href ?? "").toMatch(/^mailto:/);
  });

  test("every interactive control on public surfaces has an accessible name", async ({ page }) => {
    for (const path of ["/", "/estimator", "/estimate/options/definitely-not-a-real-token"]) {
      await page.goto(path);
      expect(
        await namelessControls(page),
        `${path}: interactive controls missing an accessible name`
      ).toEqual([]);
    }
  });
});

test.describe("async status + shell (capability-gated)", () => {
  test("estimate generation announces async status via aria-live", async ({ page }) => {
    // The public /estimator shows finished samples and runs no model, so the
    // live generation contract is checked where generation runs: the
    // signed-in workspace estimator, which mounts the same panel.
    skipUnless("tenantA", "aiModel");
    test.setTimeout(300_000); // live model call

    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
    await gotoApp(page, "/app/estimator");
    await page
      .locator("#aiestimate-panel-project-brief")
      .fill("Two day corporate interview shoot in Dallas with edit and color.");
    await page.getByRole("button", { name: "Generate Estimate" }).click();

    // Contract: while generation streams, a live region (aria-live or
    // role=status) announces progress so the async state is not visual-only.
    await expect(
      page.locator('[aria-live], [role="status"]').first(),
      "async generation status must be announced via a live region"
    ).toBeVisible({ timeout: 60_000 });
  });

  test("app shell and drawer are keyboard navigable with visible focus", async ({ page }) => {
    skipUnless("tenantA", "testDb");

    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
    await gotoApp(page, "/app");

    // Every shell control carries an accessible name.
    expect(await namelessControls(page), "/app: controls missing an accessible name").toEqual([]);

    // The shell's primary navigation is reachable by keyboard alone with
    // visible focus.
    const primaryNav = await tabUntil(page, (info) => /^\/app\//.test(info.href ?? ""), 40);
    expect(
      primaryNav,
      "the shell's primary navigation must be reachable by keyboard alone"
    ).toBeTruthy();
    expectVisibleFocus(primaryNav!, "shell primary navigation");

    // The primary CREATE action is reachable by keyboard alone.
    //
    // This assertion originally ran on /app and tabbed for "+ New estimate".
    // It failed the first time it was ever executed (CI only started seeding a
    // tenant in #157), and that PR concluded the control did not exist. That
    // conclusion was WRONG: the control is real, a Link to /app/estimates/new
    // rendered as "+ New Estimate" in app/app/estimates/EstimateList.tsx. The
    // #157 grep was case-sensitive and missed the capital E. What was actually
    // wrong is the PAGE: /app redirects to getting-started or the projects
    // landing, and the create action lives on the estimates list. Assert it
    // where it ships.
    await gotoApp(page, "/app/estimates");
    await expect(page.getByRole("link", { name: /\+ New Estimate/i })).toBeVisible({
      timeout: 30_000,
    });
    const newEstimate = await tabUntil(page, (info) => /new estimate/i.test(info.text), 60);
    expect(newEstimate, "+ New Estimate must be keyboard reachable").toBeTruthy();
    expectVisibleFocus(newEstimate!, "estimates create action");
    expect(newEstimate!.href ?? "", "it must actually go to the create route").toContain(
      "/app/estimates/new"
    );

    // Drawer contract (phase-2 shell): below the 1024px breakpoint the sidebar
    // collapses and the top-bar hamburger opens a modal drawer that Escape
    // closes. Resize to a mobile viewport so the hamburger is the visible nav.
    await page.setViewportSize({ width: 390, height: 844 });
    const drawerToggle = page.getByRole("button", { name: /open navigation/i });
    test.skip(
      (await drawerToggle.count()) === 0,
      "app shell drawer not shipped yet (phase-2 surface); keyboard contract pending"
    );

    // Keyboard-open: focus the hamburger, activate it, the drawer dialog opens.
    await drawerToggle.first().focus();
    expectVisibleFocus((await focusedElement(page))!, "drawer hamburger toggle");
    await page.keyboard.press("Enter");

    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    // Focus moves into the panel on open (DialogShell focus-trap port).
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBeTruthy();

    // Escape closes it and restores focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    expect(
      await drawerToggle.first().evaluate((el) => el === document.activeElement),
      "focus returns to the hamburger after Escape"
    ).toBeTruthy();
  });
});
