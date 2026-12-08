import LibraryDocumentEditor from "@/components/library/LibraryDocumentEditor";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "New library document · Production Engine" };

export default function NewLibraryDocumentPage() {
  return <AdminPaperPage width="wide"><header><p className="text-xs uppercase tracking-[.24em] text-muted">Library</p><h1 className="mt-1 text-3xl font-semibold text-white">Add company document</h1><p className="mt-2 text-sm text-chrome">Import authored HTML as reusable client collateral.</p></header><LibraryDocumentEditor /></AdminPaperPage>;
}
