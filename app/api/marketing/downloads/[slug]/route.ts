import { serveDownload } from "@/lib/marketplace/download-access";

export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  return serveDownload(request, (await context.params).slug);
}
