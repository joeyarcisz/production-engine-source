/**
 * Redirect shim. Scope Engine was renamed Project Engine; this route kept the
 * old URL alive by re-exporting the new page's component, which meant one
 * screen rendered at two live URLs.
 *
 * That is why it changed. Guidance resolves by pathname, so /app/project-engine
 * carried a written page and /app/scope-engine rendered the identical screen
 * with no "What this page is for" line at all. Every other legacy route in this
 * app already redirects rather than re-exports: /app/leads, /app/portal,
 * /app/pipeline/sales-actions, /app/settings/users and
 * /app/settings/task-template. This is now the same shape, and there is one
 * canonical URL per screen again.
 *
 * The /api/scope-engine/* routes are a different thing and keep their names.
 */
import { redirect } from "next/navigation";

export default function LegacyScopeEngineRedirect() {
  redirect("/app/project-engine");
}
