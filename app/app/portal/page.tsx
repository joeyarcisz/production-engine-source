/**
 * /app/portal had no page of its own, so it was a hard 404 while
 * /app/portal/requests underneath it worked. Anyone who trimmed the URL, or
 * followed a link to the section rather than the page, hit a dead end. The
 * section has exactly one surface, so it redirects there instead of inventing
 * an index that would only ever hold one link.
 */
import { redirect } from "next/navigation";

export default function PortalIndex() {
  redirect("/app/portal/requests");
}
