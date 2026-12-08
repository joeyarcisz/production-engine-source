import CrewSourceClient from "./CrewSourceClient";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Find crew · Production Engine" };

// Auth + tenant scoping inherited from app/admin/layout.tsx, same as the rest
// of /app/people. This page is additive and read-only; it does not change
// the existing People list.
export default function FindCrewPage() {
  return (
    <AdminPaperPage width="standard">
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Find crew
        </h1>
        <p className="text-muted text-sm mt-1">
          Search the crew network and rank by who you have worked with, fit,
          availability, rate, and rating.
        </p>
      </div>
      <CrewSourceClient />
    </div>
    </AdminPaperPage>
  );
}
