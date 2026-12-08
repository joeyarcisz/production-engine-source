import DocumentDashboard from "@/components/documents/DocumentDashboard";
import AddPaperworkButton from "@/components/documents/AddPaperworkButton";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "My documents · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * This page drew its own header rather than using the one every other
 * workspace surface uses, so Documents was the odd page out: a 3xl semibold
 * sentence case title where Projects, Wrap and Crew carry the masthead, and no
 * rule under it.
 *
 * The colours were the worse half. `text-zinc-500`, `text-zinc-400`,
 * `text-zinc-600` and `text-zinc-300` are dark theme greys, and paper does not
 * re-point them the way it re-points the tokens. The one link out of this
 * page, into the template library, computed to roughly 1.4:1 against the
 * stock, which is the page's only door and the hardest thing on it to see.
 *
 * Those prose links are gone: every route in is a row on the one "Add
 * paperwork" sheet (AddPaperworkButton), and the header keeps one sentence.
 */
export default function DocumentsPage() {
  return (
    <AdminPaperPage width="wide">
      <AdminPaperHeader
        title="My documents"
        summary="Your saved drafts and completed documents across every project."
        action={<AddPaperworkButton />}
      />
      <DocumentDashboard />
    </AdminPaperPage>
  );
}
