import { handleMcpPost } from "../handler";

export { GET, DELETE } from "../route";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

/** The route fixes its audience, regardless of the incoming URL or headers. */
export function POST(request: Request) {
  return handleMcpPost(request, true);
}
