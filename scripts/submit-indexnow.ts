import process from "node:process";
import {
  buildIndexNowPayload,
  extractSitemapUrls,
  INDEXNOW_ENDPOINT,
  INDEXNOW_HOST,
  INDEXNOW_KEY,
  INDEXNOW_KEY_LOCATION,
  INDEXNOW_SITEMAP_URL,
  intendedResourceUrls,
  validateResourceUrls,
} from "../lib/indexnow";

const SUBMIT_FLAG = "--submit";
const CONFIRMATION_FLAG = `--confirm-host=${INDEXNOW_HOST}`;

async function checkedFetch(url: string, expectedContentType: string): Promise<Response> {
  const response = await fetch(url, {
    headers: {
      accept: expectedContentType,
      "user-agent": "Production-Engine-IndexNow/1.0",
    },
    redirect: "manual",
  });

  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(`Preflight expected HTTP 200 from ${url}, received ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes(expectedContentType)) {
    await response.body?.cancel();
    throw new Error(
      `Preflight expected ${expectedContentType} from ${url}, received ${contentType || "no Content-Type"}`,
    );
  }

  return response;
}

async function loadAndValidateResources(): Promise<{
  sitemapUrlCount: number;
  urls: string[];
}> {
  const sitemapResponse = await checkedFetch(INDEXNOW_SITEMAP_URL, "application/xml");
  const sitemapUrls = extractSitemapUrls(await sitemapResponse.text());
  const urls = validateResourceUrls(intendedResourceUrls());
  const missingFromSitemap = urls.filter((url) => !sitemapUrls.includes(url));
  if (missingFromSitemap.length > 0) {
    throw new Error(`Buyer-intent resources are missing from the sitemap: ${missingFromSitemap.join(", ")}`);
  }

  await Promise.all(
    urls.map(async (url) => {
      const response = await checkedFetch(url, "text/html");
      await response.body?.cancel();
    }),
  );

  return { sitemapUrlCount: sitemapUrls.length, urls };
}

async function verifyKeyFile(): Promise<void> {
  const response = await checkedFetch(INDEXNOW_KEY_LOCATION, "text/plain");
  const proof = (await response.text()).trim();
  if (proof !== INDEXNOW_KEY) {
    throw new Error("The live IndexNow proof file does not contain the expected key");
  }
}

function parseMode(args: string[]): "preflight" | "submit" {
  if (args.length === 0) return "preflight";
  if (
    args.length !== 2
    || !args.includes(SUBMIT_FLAG)
    || !args.includes(CONFIRMATION_FLAG)
  ) {
    throw new Error(`Submission requires exactly: ${SUBMIT_FLAG} ${CONFIRMATION_FLAG}`);
  }
  return "submit";
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  await verifyKeyFile();
  const { sitemapUrlCount, urls } = await loadAndValidateResources();
  const receipt: Record<string, unknown> = {
    mode,
    endpoint: INDEXNOW_ENDPOINT,
    host: INDEXNOW_HOST,
    keyLocation: INDEXNOW_KEY_LOCATION,
    sitemap: INDEXNOW_SITEMAP_URL,
    sitemapUrlCount,
    urlCount: urls.length,
    liveUrlStatus: 200,
    submittedAt: null,
    responseStatus: null,
    responseStatusText: null,
    responseBody: null,
  };

  if (mode === "preflight") {
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    return;
  }

  const submittedAt = new Date().toISOString();
  const response = await fetch(INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: {
      accept: "application/json, text/plain, */*",
      "content-type": "application/json; charset=utf-8",
      "user-agent": "Production-Engine-IndexNow/1.0",
    },
    body: JSON.stringify(buildIndexNowPayload(urls)),
    redirect: "manual",
  });
  const responseBody = await response.text();

  receipt.submittedAt = submittedAt;
  receipt.responseStatus = response.status;
  receipt.responseStatusText = response.statusText;
  receipt.responseBody = responseBody || null;
  receipt.outcome = response.status === 200
    ? "received"
    : response.status === 202
      ? "received-key-validation-pending"
      : "rejected";

  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);

  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`IndexNow rejected the submission with HTTP ${response.status}`);
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
