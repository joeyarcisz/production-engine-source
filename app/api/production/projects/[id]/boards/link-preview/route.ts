import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { safePublicFetch, UnsafeUrlError } from "@/lib/safe-public-fetch";

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { url } = await request.json();

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }

    // Only allow HTTP/HTTPS
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      return NextResponse.json({ error: "Only HTTP/HTTPS URLs are supported" }, { status: 400 });
    }

    let domain: string;
    try {
      domain = new URL(url).hostname;
    } catch {
      return NextResponse.json({ error: "URL is not valid" }, { status: 400 });
    }
    const empty = { title: null, description: null, image: null, favicon: null, domain };

    // Server-side fetch of a URL a member typed: private hosts in any spelling,
    // names that resolve to a private address, and redirects into one are all
    // refused by lib/safe-public-fetch.ts. Reads at most 1 MB, and stops at the
    // end of <head>, where every tag below lives.
    let html: string;
    try {
      const page = await safePublicFetch(url, {
        accept: "text/html",
        maxBytes: 1024 * 1024,
        timeoutMs: 5000,
        userAgent: "Mozilla/5.0 (compatible; PEBot/1.0)",
        truncate: true,
        stopAt: "</head>",
      });
      html = new TextDecoder().decode(page.body);
    } catch (error) {
      if (error instanceof UnsafeUrlError && error.code === "private_host") {
        return NextResponse.json({ error: "Internal URLs are not allowed" }, { status: 400 });
      }
      if (!(error instanceof UnsafeUrlError)) {
        logError({ route: "POST /api/production/projects/[id]/boards/link-preview (fetch)" }, error);
      }
      return NextResponse.json(empty);
    }

    // Parse OG tags
    const getMetaContent = (property: string): string | null => {
      const regex = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, "i");
      const altRegex = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, "i");
      return regex.exec(html)?.[1] || altRegex.exec(html)?.[1] || null;
    };

    const title = getMetaContent("og:title") || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || null;
    const description = getMetaContent("og:description") || getMetaContent("description") || null;
    const image = getMetaContent("og:image") || null;

    const faviconMatch = html.match(/<link[^>]+rel=["'](?:icon|shortcut icon)["'][^>]+href=["']([^"']+)["']/i);
    let favicon = faviconMatch?.[1] || null;
    if (favicon && !favicon.startsWith("http")) {
      favicon = new URL(favicon, url).href;
    }
    if (!favicon) {
      favicon = `https://${domain}/favicon.ico`;
    }

    return NextResponse.json({ title, description, image, favicon, domain });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/boards/link-preview" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
