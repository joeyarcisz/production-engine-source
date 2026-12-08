import Link from "next/link";
import {
  listUnreviewedIntake,
  countUnreviewedIntake,
} from "@/lib/crew-intake-review";
import CrewIntakeReviewClient from "./CrewIntakeReviewClient";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";

export const metadata = { title: "Crew intake · Production Engine" };

// Always render fresh: review state changes as producers clear submissions.
export const dynamic = "force-dynamic";

async function CrewIntakeReviewPageInner() {
  // The list is capped (take=100); the count is the true total, so the client
  // can surface "showing N of M" rather than silently truncating the queue.
  const [submissions, totalCount] = await Promise.all([
    listUnreviewedIntake(),
    countUnreviewedIntake(),
  ]);

  return (
    <AdminPaperPage width="standard">
    <div>
      <div className="mb-6">
        <Link
          href="/app/people"
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
        >
          Back to People
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-white font-[family-name:var(--font-heading)]">
          Crew Intake
        </h1>
        <p className="mt-1 text-sm text-muted">
          New crew profiles submitted through the public form, awaiting your review.
        </p>
      </div>
      <CrewIntakeReviewClient submissions={submissions} totalCount={totalCount} />
    </div>
    </AdminPaperPage>
  );
}


/** PE page seam: enter the tenant scope, then run the donor body verbatim. */
export default async function CrewIntakeReviewPage() {
  const page = await getPageTenant();
  if (!page) {
    return (
      <main style={{ minHeight: "100vh", padding: "80px 24px" }}>
        <Link href="/sign-in">Sign in</Link>
      </main>
    );
  }
  return withTenant(
    { ...page.ctx },
    () => CrewIntakeReviewPageInner()
  );
}
