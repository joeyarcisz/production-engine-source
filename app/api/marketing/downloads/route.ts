import { captureDownload } from "@/lib/marketplace/download-access";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return captureDownload(request);
}
