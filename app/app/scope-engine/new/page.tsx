/** Redirect shim. See ../page.tsx for why these stopped re-exporting. */
import { redirect } from "next/navigation";

export default function LegacyScopeEngineNewRedirect() {
  redirect("/app/project-engine/new");
}
