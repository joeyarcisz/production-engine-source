import { redirect } from "next/navigation";

// Discovery Intake was absorbed into Opportunity OS. Unprocessed
// conversations now render inline above the kanban on /app/pipeline,
// and the standalone /app/leads route exists only as a deep-link
// redirect for legacy bookmarks and emails.
export default function LeadsPage() {
  redirect("/app/pipeline");
}
