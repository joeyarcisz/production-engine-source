import { defineConfig, devices } from "@playwright/test";

// Specs that send their own X-Real-IP (paid-beta-journey, client-link) rely on
// per-IP rate-limit buckets, as on Vercel. Off Vercel the app ignores those
// headers unless TRUST_PROXY_HEADERS=1 (lib/client-ip.ts), so the server
// Playwright starts inherits it from here.
process.env.TRUST_PROXY_HEADERS ??= "1";

const requestedPort = Number.parseInt(
  process.env.PLAYWRIGHT_PORT || "3100",
  10
);
const port =
  Number.isInteger(requestedPort) &&
  requestedPort >= 1024 &&
  requestedPort <= 65_535
    ? requestedPort
    : 3100;
const baseURL =
  process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  expect: {
    timeout: 8_000,
  },
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  // PLAYWRIGHT_PREBUILT=1 means the caller already ran `npm run build` as its own
  // step, so start the existing bundle rather than rebuilding. CI sets it: a build
  // folded into webServer reports its failures as an opaque
  // "Timed out waiting from config.webServer" instead of the actual build error.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: process.env.PLAYWRIGHT_PREBUILT
          ? `npm run start -- --port ${port}`
          : `npm run build && npm run start -- --port ${port}`,
        reuseExistingServer: !process.env.CI,
        timeout: process.env.PLAYWRIGHT_PREBUILT ? 120_000 : 600_000,
        url: baseURL,
        // `stdout` is the line that changes behaviour: Playwright defaults it
        // to "ignore" and drops the server's stdout on the floor. `stderr`
        // already defaults to "pipe" and is written out only to say so, since
        // the asymmetry is easy to misremember in both directions (measured
        // both ways against playwright 1.x rather than taken from the docs;
        // re-measured 2026-09-05 as an A/B on this suite, 9 `[WebServer]`
        // lines with the stdout line and 0 without).
        //
        // What is lost with stdout ignored is what a Next server says about
        // itself on the way up: the startup banner and `Ready in 67ms`. On a
        // hang that is the load-bearing fact, because it separates a server
        // that never became ready from one that came up and then stopped
        // answering. Application `console.log` from route handlers and server
        // components rides the same channel.
        //
        // Not available here, despite being the obvious thing to reach for:
        // the per-request line that splits framework time from handler time,
        // `GET /signup 200 in 252ms (next.js: 194ms, application-code: 35ms)`.
        // Next emits that only from dev/log-requests.js, and both webServer
        // branches above end in `npm run start`, so this suite never has a dev
        // server to emit it. `logging.incomingRequests` does not enable it for
        // `next start` either. Measured 2026-09-05: two 200s served through
        // `next start`, zero request lines logged.
        //
        // Worth having because of how this fails when it fails. In
        // callsheet-ios a journeys server stayed alive and answered nothing,
        // forever, and the only visible symptom was net::ERR_ABORTED on every
        // later navigation. That error names Playwright tearing the page down
        // at the test timeout, not a refused connection, so it points at the
        // wrong layer and arrives long after the fault. The real signature was
        // in the trace network log: status -1 with no response headers, a
        // request that never got a reply. Two occurrences, three sessions, no
        // cause established.
        //
        // Costs nothing on a green run.
        stdout: "pipe",
        stderr: "pipe",
        // Opens app/app/system/status-probe, the only route that can make an
        // authenticated page fail on demand. Without it that route 404s, and
        // tests/e2e/authenticated-status-codes.spec.ts cannot prove that a
        // throwing page refuses to report 200. Off everywhere else.
        env: { ...process.env, PE_STATUS_PROBE: "1" },
      },
  // The JSON report is what scripts/assert-e2e-honest.mjs reads to prove the
  // suite did not quietly regress into skipping its load-bearing specs.
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/results.json" }],
  ],
  projects: [
    // Establishes one session per seeded tenant and caches it to
    // playwright/.auth. Everything else replays that cookie, so the whole run
    // costs two calls to the rate-limited /api/auth/login. Skips itself (and
    // therefore costs nothing) when no tenant credentials are configured.
    {
      name: "auth-setup",
      testMatch: /auth\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "desktop-chromium",
      dependencies: ["auth-setup"],
      testIgnore: /auth\.setup\.ts$/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: "mobile-chromium",
      dependencies: ["auth-setup"],
      // every-nav-page-opens walks 100+ routes. The server render it checks is
      // the same one desktop-chromium already checked, so running it twice buys
      // no signal and costs minutes. Ignored here rather than skipped at
      // runtime: scripts/assert-e2e-honest.mjs treats a skip as something that
      // has to justify itself, and this is a config fact, not a stopped test.
      testIgnore: [/auth\.setup\.ts$/, /every-nav-page-opens\.spec\.ts$/],
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
