import {
  buildIndexNowSitemapPayload,
  INDEXNOW_ENDPOINT,
  shouldPingIndexNowAfterBuild,
} from "../lib/indexnow";
import { buildSitemap } from "../lib/marketing-sitemap";

/**
 * Post-build IndexNow ping for the live Vercel deploy.
 *
 * The protocol key lives in a public proof file at the site root. This
 * script does not read a secret. Preview, local, and non-deploy builds
 * skip the POST. A network or IndexNow HTTP failure is logged and does
 * not fail the build.
 */
async function main() {
  if (!shouldPingIndexNowAfterBuild()) {
    process.stdout.write("IndexNow ping skipped: not a live Vercel deploy\n");
    return;
  }

  const urls = buildSitemap().map((entry) => entry.url);
  const payload = buildIndexNowSitemapPayload(urls);

  try {
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: {
        accept: "application/json, text/plain, */*",
        "content-type": "application/json; charset=utf-8",
        "user-agent": "PE-IndexNow/1.0",
      },
      body: JSON.stringify(payload),
      redirect: "manual",
    });
    const responseBody = await response.text();
    process.stdout.write(
      `${JSON.stringify(
        {
          endpoint: INDEXNOW_ENDPOINT,
          urlCount: urls.length,
          responseStatus: response.status,
          responseStatusText: response.statusText,
          responseBody: responseBody || null,
        },
        null,
        2,
      )}\n`,
    );
    if (response.status !== 200 && response.status !== 202) {
      process.stderr.write(
        `IndexNow ping returned HTTP ${response.status}; deploy continues\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `IndexNow ping failed; deploy continues: ${
        error instanceof Error ? error.message : String(error)
      }\n`,
    );
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
