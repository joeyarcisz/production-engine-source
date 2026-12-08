import { buildLlmsTxt } from "@/lib/llms-txt";

/**
 * GET /llms.txt
 *
 * Plain-text entity file at the site root. Built from lib/entity.ts so the
 * JSON-LD graph and this file cannot drift apart.
 */
export function GET() {
  return new Response(buildLlmsTxt(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
