import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";

function isPrivateHost(hostname: string): boolean {
  // Block localhost variants
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "0.0.0.0") {
    return true;
  }
  // Block private IPv4 ranges (10.x, 172.16-31.x, 192.168.x)
  const parts = hostname.split(".").map(Number);
  if (parts.length === 4 && parts.every((p) => !isNaN(p))) {
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local
    if (parts[0] === 0) return true;
  }
  // Block .local, .internal, .localhost TLDs
  if (hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".localhost")) {
    return true;
  }
  return false;
}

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

    // Block private/internal IPs to prevent SSRF
    const hostname = new URL(url).hostname;
    if (isPrivateHost(hostname)) {
      return NextResponse.json({ error: "Internal URLs are not allowed" }, { status: 400 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; PEBot/1.0)",
          "Accept": "text/html",
        },
      });

      clearTimeout(timeout);

      const domain = new URL(url).hostname;

      if (!res.ok) {
        return NextResponse.json({ title: null, description: null, image: null, favicon: null, domain });
      }

      // Read max 1MB
      const reader = res.body?.getReader();
      if (!reader) {
        return NextResponse.json({ title: null, description: null, image: null, favicon: null, domain });
      }

      let html = "";
      let bytesRead = 0;
      const maxBytes = 1024 * 1024;
      const decoder = new TextDecoder();

      while (bytesRead < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        bytesRead += value.length;
        html += decoder.decode(value, { stream: true });
        if (html.includes("</head>")) break;
      }
      reader.cancel();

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
      logError({ route: "POST /api/production/projects/[id]/boards/link-preview (fetch)" }, error);
      clearTimeout(timeout);
      const domain = new URL(url).hostname;
      return NextResponse.json({ title: null, description: null, image: null, favicon: null, domain });
    }
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/boards/link-preview" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
