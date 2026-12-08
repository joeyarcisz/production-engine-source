/**
 * Donor-compatible redirect keeps every legacy project-list link working.
 */
import { redirect } from "next/navigation";

export default function ProjectsStubRedirect() {
  redirect("/app/production/projects");
}
